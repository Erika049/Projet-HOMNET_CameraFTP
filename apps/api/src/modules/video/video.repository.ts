import { Injectable } from "@nestjs/common";
import type { Prisma, VideoStatus } from "@prisma/client";
import type { VideoCadence } from "@camera-ftp/shared";
import { CLIENT_VISIBLE_IMAGE } from "../../common/images/client-visible-images";
import { PrismaService } from "../../database/prisma.service";
import type { ExistingVideo, VideoCamera, VideoImage, VideoPolicyContext } from "./video.types";

const DEFAULT_RETENTION_DAYS = 7;
const ACTIVE_STATUSES: VideoStatus[] = ["PENDING", "PROCESSING"];
const EXISTING_EXCLUDED_STATUSES: VideoStatus[] = ["FAILED", "CANCELLED"];

export type VideoPolicySnapshot = {
  camera: VideoCamera | null;
  images: VideoImage[];
  existingVideo: ExistingVideo | null;
  quota: VideoPolicyContext["quota"];
  /** Conservation accessible : jours courants + prolongation de l'offre. */
  retentionDays: number;
  /** Période maximale d'une vidéo selon l'offre (h), null sans abonnement. */
  maxPeriodHours: number | null;
};

export type CreateVideoRequestRecord = {
  clientId: string;
  cameraId: string;
  requestedById?: string | null;
  name: string;
  from: Date;
  to: Date;
  cadence: VideoCadence;
  imageCount: number;
};

export type ListVideoRequestsInput = {
  clientId: string;
  page: number;
  limit: number;
  status?: VideoStatus;
};

export const videoInclude = {
  camera: { select: { name: true } },
} satisfies Prisma.TimelapseVideoInclude;

@Injectable()
export class VideoRepository {
  constructor(private readonly prisma: PrismaService) {}

  async loadPolicySnapshot(
    clientId: string,
    cameraId: string,
    from: Date,
    to: Date,
  ): Promise<VideoPolicySnapshot> {
    const [camera, images, existingVideo, subscription, activeGenerations, totalVideos] =
      await Promise.all([
        this.prisma.camera.findFirst({
          where: { id: cameraId, clientId },
          select: { id: true, clientId: true, name: true, captureIntervalSeconds: true },
        }),
        this.prisma.image.findMany({
          where: {
            clientId,
            cameraId,
            ...CLIENT_VISIBLE_IMAGE,
            capturedAt: { gte: from, lte: to },
          },
          select: { id: true, capturedAt: true },
          orderBy: { capturedAt: "asc" },
        }),
        this.prisma.timelapseVideo.findFirst({
          where: {
            clientId,
            cameraId,
            periodStart: from,
            periodEnd: to,
            status: { notIn: EXISTING_EXCLUDED_STATUSES },
            deletedAt: null,
          },
          select: {
            id: true,
            name: true,
            periodStart: true,
            periodEnd: true,
            fps: true,
            status: true,
          },
          orderBy: { createdAt: "desc" },
        }),
        this.prisma.subscription.findFirst({
          where: { clientId, status: { in: ["ACTIVE", "GRACE_PERIOD"] } },
          select: {
            plan: {
              select: {
                maxConcurrentVideoJobs: true,
                maxStoredVideos: true,
                maxVideoPeriodHours: true,
                retentionDays: true,
                extendedRetentionDays: true,
              },
            },
          },
          orderBy: { startsAt: "desc" },
        }),
        this.prisma.timelapseVideo.count({
          where: { clientId, status: { in: ACTIVE_STATUSES } },
        }),
        // Vidéos réellement produites et conservées (une demande échouée ne compte pas).
        this.prisma.timelapseVideo.count({
          where: { clientId, deletedAt: null, objectKey: { not: null } },
        }),
      ]);

    return {
      // La caméra a été filtrée sur clientId : elle appartient forcément à ce client.
      camera: camera ? this.toCamera({ ...camera, clientId }) : null,
      images: images.flatMap((image) => this.toImage(image) ?? []),
      existingVideo: existingVideo ? this.toExistingVideo(existingVideo) : null,
      quota: {
        maxConcurrentGenerations: subscription?.plan.maxConcurrentVideoJobs ?? null,
        activeGenerations,
        maxVideos: subscription?.plan.maxStoredVideos ?? null,
        totalVideos,
      },
      retentionDays: subscription
        ? subscription.plan.retentionDays + subscription.plan.extendedRetentionDays
        : DEFAULT_RETENTION_DAYS,
      maxPeriodHours: subscription?.plan.maxVideoPeriodHours ?? null,
    };
  }

  async createRequest(input: CreateVideoRequestRecord): Promise<{ id: string }> {
    return this.prisma.timelapseVideo.create({
      data: {
        clientId: input.clientId,
        cameraId: input.cameraId,
        requestedById: input.requestedById ?? null,
        name: input.name,
        periodStart: input.from,
        periodEnd: input.to,
        fps: input.cadence,
        imageCount: input.imageCount,
      },
      select: { id: true },
    });
  }

  async markQueueFailed(requestId: string, code: string, message: string): Promise<void> {
    await this.prisma.timelapseVideo.updateMany({
      where: { id: requestId, status: "PENDING" },
      data: {
        status: "FAILED",
        progressPercent: 0,
        errorCode: code,
        errorMessage: message.slice(0, 255),
        completedAt: new Date(),
      },
    });
  }

  async listRequests(input: ListVideoRequestsInput) {
    const where: Prisma.TimelapseVideoWhereInput = {
      clientId: input.clientId,
      deletedAt: null,
      ...(input.status ? { status: input.status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.timelapseVideo.findMany({
        where,
        include: videoInclude,
        orderBy: { createdAt: "desc" },
        skip: (input.page - 1) * input.limit,
        take: input.limit,
      }),
      this.prisma.timelapseVideo.count({ where }),
    ]);

    return { items, total };
  }

  async findRequest(clientId: string, requestId: string) {
    return this.prisma.timelapseVideo.findFirst({
      where: { id: requestId, clientId, deletedAt: null },
      include: videoInclude,
    });
  }

  async deleteRequest(clientId: string, requestId: string): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      const request = await transaction.timelapseVideo.findFirst({
        where: {
          id: requestId,
          clientId,
          deletedAt: null,
          status: { notIn: ACTIVE_STATUSES },
        },
        select: { id: true },
      });

      if (!request) return false;

      // La ligne porte à la fois la demande et le fichier produit : une seule mise à jour suffit.
      await transaction.timelapseVideo.update({
        where: { id: requestId },
        data: { deletedAt: new Date(), status: "CANCELLED" },
      });

      return true;
    });
  }

  private toCamera(camera: {
    id: string;
    clientId: string;
    name: string;
    captureIntervalSeconds: number;
  }): VideoCamera {
    return camera;
  }

  private toImage(image: { id: bigint; capturedAt: Date | null }): VideoImage | null {
    // Le filtre sur la période exclut déjà les images sans date de capture.
    if (!image.capturedAt) return null;
    return { id: image.id.toString(), capturedAt: image.capturedAt, available: true };
  }

  private toExistingVideo(video: {
    id: string;
    name: string;
    periodStart: Date;
    periodEnd: Date;
    fps: number;
    status: VideoStatus;
  }): ExistingVideo {
    return {
      id: video.id,
      name: video.name,
      from: video.periodStart,
      to: video.periodEnd,
      cadence: video.fps as VideoCadence,
      status: video.status,
    };
  }
}

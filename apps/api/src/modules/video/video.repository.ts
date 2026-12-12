import { Injectable } from "@nestjs/common";
import type { Prisma, VideoRequestStatus } from "@prisma/client";
import type { VideoCadence } from "@camera-ftp/shared";
import { PrismaService } from "../../database/prisma.service";
import type { ExistingVideo, VideoCamera, VideoImage, VideoPolicyContext } from "./video.types";

const DEFAULT_RETENTION_DAYS = 7;
const ACTIVE_STATUSES: VideoRequestStatus[] = ["en_attente", "en_cours"];
const EXISTING_EXCLUDED_STATUSES: VideoRequestStatus[] = ["echec", "annulee"];

export type VideoPolicySnapshot = {
  camera: VideoCamera | null;
  images: VideoImage[];
  existingVideo: ExistingVideo | null;
  quota: VideoPolicyContext["quota"];
  retentionDays: number;
};

export type CreateVideoRequestRecord = {
  clientId: string;
  cameraId: string;
  name: string | null;
  from: Date;
  to: Date;
  cadence: VideoCadence;
  imageCount: number;
};

export type ListVideoRequestsInput = {
  clientId: string;
  page: number;
  limit: number;
  status?: VideoRequestStatus;
};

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
            status: "disponible",
            capturedAt: { gte: from, lte: to },
          },
          select: { id: true, capturedAt: true },
          orderBy: { capturedAt: "asc" },
        }),
        this.prisma.videoRequest.findFirst({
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
            cadence: true,
            status: true,
          },
          orderBy: { createdAt: "desc" },
        }),
        this.prisma.subscription.findFirst({
          where: { clientId, status: { in: ["actif", "grace"] } },
          select: {
            offer: {
              select: {
                maxConcurrentGenerations: true,
                maxVideos: true,
                retentionDays: true,
              },
            },
          },
          orderBy: { startedAt: "desc" },
        }),
        this.prisma.videoRequest.count({
          where: { clientId, status: { in: ACTIVE_STATUSES } },
        }),
        this.prisma.video.count({ where: { clientId, deletedAt: null } }),
      ]);

    return {
      camera: camera ? this.toCamera(camera) : null,
      images: images.map((image) => this.toImage(image)),
      existingVideo: existingVideo ? this.toExistingVideo(existingVideo) : null,
      quota: {
        maxConcurrentGenerations: subscription?.offer.maxConcurrentGenerations ?? null,
        activeGenerations,
        maxVideos: subscription?.offer.maxVideos ?? null,
        totalVideos,
      },
      retentionDays: subscription?.offer.retentionDays ?? DEFAULT_RETENTION_DAYS,
    };
  }

  async createRequest(input: CreateVideoRequestRecord): Promise<{ id: string }> {
    return this.prisma.videoRequest.create({
      data: {
        clientId: input.clientId,
        cameraId: input.cameraId,
        name: input.name,
        periodStart: input.from,
        periodEnd: input.to,
        cadence: input.cadence,
        imageCount: input.imageCount,
      },
      select: { id: true },
    });
  }

  async markQueueFailed(requestId: string, code: string, message: string): Promise<void> {
    await this.prisma.videoRequest.updateMany({
      where: { id: requestId, status: "en_attente" },
      data: {
        status: "echec",
        progressPercent: 0,
        errorCode: code,
        errorMessage: message,
        finishedAt: new Date(),
      },
    });
  }

  async listRequests(input: ListVideoRequestsInput) {
    const where: Prisma.VideoRequestWhereInput = {
      clientId: input.clientId,
      deletedAt: null,
      ...(input.status ? { status: input.status } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.videoRequest.findMany({
        where,
        include: {
          camera: { select: { name: true } },
          video: true,
        },
        orderBy: { createdAt: "desc" },
        skip: (input.page - 1) * input.limit,
        take: input.limit,
      }),
      this.prisma.videoRequest.count({ where }),
    ]);

    return { items, total };
  }

  async findRequest(clientId: string, requestId: string) {
    return this.prisma.videoRequest.findFirst({
      where: { id: requestId, clientId, deletedAt: null },
      include: {
        camera: { select: { name: true } },
        video: true,
      },
    });
  }

  async deleteRequest(clientId: string, requestId: string): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      const request = await transaction.videoRequest.findFirst({
        where: {
          id: requestId,
          clientId,
          deletedAt: null,
          status: { notIn: ACTIVE_STATUSES },
        },
        select: { id: true },
      });

      if (!request) return false;

      const deletedAt = new Date();
      await transaction.video.updateMany({
        where: { requestId, clientId, deletedAt: null },
        data: { deletedAt },
      });
      await transaction.videoRequest.update({
        where: { id: requestId },
        data: { deletedAt, status: "annulee" },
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

  private toImage(image: { id: string; capturedAt: Date }): VideoImage {
    return { id: image.id, capturedAt: image.capturedAt, available: true };
  }

  private toExistingVideo(video: {
    id: string;
    name: string | null;
    periodStart: Date;
    periodEnd: Date;
    cadence: number;
    status: VideoRequestStatus;
  }): ExistingVideo {
    return {
      id: video.id,
      name: video.name ?? "Vidéo sans nom",
      from: video.periodStart,
      to: video.periodEnd,
      cadence: video.cadence as VideoCadence,
      status: video.status,
    };
  }
}

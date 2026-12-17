import type { PrismaClient } from "@prisma/client";
import type {
  LoadedTimelapseJob,
  TimelapseCompletion,
  TimelapseJobRepository,
  TimelapseSourceImage,
} from "./timelapse.processor";

export class PrismaTimelapseRepository implements TimelapseJobRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async load(
    requestId: string,
    clientId: string,
    cameraId: string,
  ): Promise<LoadedTimelapseJob | null> {
    const request = await this.prisma.timelapseVideo.findFirst({
      where: { id: requestId, clientId, cameraId },
      select: {
        id: true,
        clientId: true,
        cameraId: true,
        periodStart: true,
        periodEnd: true,
        fps: true,
        status: true,
        camera: {
          select: {
            captureIntervalSeconds: true,
          },
        },
      },
    });

    if (!request) return null;

    const images = await this.prisma.image.findMany({
      where: {
        clientId,
        cameraId,
        status: "AVAILABLE",
        // Période masquée ou archivée par HOMNET : exclue de la vidéo (CON-02).
        folder: { visibility: "VISIBLE" },
        capturedAt: {
          gte: request.periodStart,
          lte: request.periodEnd,
        },
      },
      select: {
        id: true,
        capturedAt: true,
        objectKey: true,
      },
      orderBy: {
        capturedAt: "asc",
      },
    });

    return {
      request: {
        id: request.id,
        clientId: request.clientId,
        cameraId: request.cameraId,
        from: request.periodStart,
        to: request.periodEnd,
        cadence: request.fps,
        status: request.status,
        captureIntervalSeconds: request.camera.captureIntervalSeconds,
      },
      images: images.flatMap((image): TimelapseSourceImage[] =>
        // Le filtre sur la période exclut déjà les images sans date de capture.
        image.capturedAt
          ? [{ id: image.id.toString(), capturedAt: image.capturedAt, storageKey: image.objectKey }]
          : [],
      ),
    };
  }

  async markRunning(requestId: string): Promise<boolean> {
    const updated = await this.prisma.timelapseVideo.updateMany({
      where: {
        id: requestId,
        status: {
          in: ["PENDING", "PROCESSING", "FAILED"],
        },
      },
      data: {
        status: "PROCESSING",
        progressPercent: 0,
        attempts: { increment: 1 },
        errorCode: null,
        errorMessage: null,
        startedAt: new Date(),
        completedAt: null,
      },
    });

    return updated.count > 0;
  }

  async markCompleted(requestId: string, completion: TimelapseCompletion): Promise<void> {
    // La demande et la vidéo produite vivent sur la même ligne (timelapse_videos).
    const updated = await this.prisma.timelapseVideo.updateMany({
      where: {
        id: requestId,
        status: "PROCESSING",
      },
      data: {
        status: completion.status,
        progressPercent: 100,
        imageCount: completion.imageCount,
        missingImageCount: completion.missingImageCount,
        errorCode: null,
        errorMessage: null,
        objectKey: completion.storageKey,
        durationSeconds: completion.durationSeconds,
        sizeBytes: BigInt(completion.sizeBytes),
        deletedAt: null,
        completedAt: new Date(),
      },
    });

    if (updated.count === 0) {
      throw new Error(`La demande vidéo ${requestId} n'est plus en cours.`);
    }
  }

  async markRetrying(requestId: string): Promise<void> {
    await this.prisma.timelapseVideo.updateMany({
      where: { id: requestId, status: "PROCESSING" },
      data: { status: "PENDING", progressPercent: 0, startedAt: null },
    });
  }

  async markFailed(requestId: string, code: string, message: string): Promise<void> {
    await this.prisma.timelapseVideo.updateMany({
      where: {
        id: requestId,
        status: {
          in: ["PROCESSING", "FAILED"],
        },
      },
      data: {
        status: "FAILED",
        progressPercent: 0,
        errorCode: code.slice(0, 50),
        errorMessage: message.slice(0, 255),
        completedAt: new Date(),
      },
    });
  }
}

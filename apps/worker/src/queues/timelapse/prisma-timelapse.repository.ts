import type { PrismaClient } from "@prisma/client";
import type {
  LoadedTimelapseJob,
  TimelapseCompletion,
  TimelapseJobRepository,
} from "./timelapse.processor";

export class PrismaTimelapseRepository implements TimelapseJobRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async load(
    requestId: string,
    clientId: string,
    cameraId: string,
  ): Promise<LoadedTimelapseJob | null> {
    const request = await this.prisma.videoRequest.findFirst({
      where: { id: requestId, clientId, cameraId },
      select: {
        id: true,
        clientId: true,
        cameraId: true,
        periodStart: true,
        periodEnd: true,
        cadence: true,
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
        status: "disponible",
        capturedAt: {
          gte: request.periodStart,
          lte: request.periodEnd,
        },
      },
      select: {
        id: true,
        capturedAt: true,
        storageKey: true,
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
        cadence: request.cadence,
        status: request.status,
        captureIntervalSeconds: request.camera.captureIntervalSeconds,
      },
      images,
    };
  }

  async markRunning(requestId: string): Promise<boolean> {
    const updated = await this.prisma.videoRequest.updateMany({
      where: {
        id: requestId,
        status: {
          in: ["en_attente", "en_cours", "echec"],
        },
      },
      data: {
        status: "en_cours",
        progressPercent: 0,
        errorCode: null,
        errorMessage: null,
        startedAt: new Date(),
        finishedAt: null,
      },
    });

    return updated.count > 0;
  }

  async markCompleted(requestId: string, completion: TimelapseCompletion): Promise<void> {
    await this.prisma.$transaction(async (transaction) => {
      const updated = await transaction.videoRequest.updateMany({
        where: {
          id: requestId,
          status: "en_cours",
        },
        data: {
          status: completion.status,
          progressPercent: 100,
          imageCount: completion.imageCount,
          missingImageCount: completion.missingImageCount,
          errorCode: null,
          errorMessage: null,
          finishedAt: new Date(),
        },
      });

      if (updated.count === 0) {
        throw new Error(`La demande vidéo ${requestId} n'est plus en cours.`);
      }

      await transaction.video.upsert({
        where: {
          requestId,
        },
        create: {
          requestId,
          clientId: completion.clientId,
          cameraId: completion.cameraId,
          storageKey: completion.storageKey,
          durationSeconds: completion.durationSeconds,
          sizeBytes: completion.sizeBytes,
        },
        update: {
          storageKey: completion.storageKey,
          durationSeconds: completion.durationSeconds,
          sizeBytes: completion.sizeBytes,
          deletedAt: null,
        },
      });
    });
  }

  async markFailed(requestId: string, code: string, message: string): Promise<void> {
    await this.prisma.videoRequest.updateMany({
      where: {
        id: requestId,
        status: {
          in: ["en_cours", "echec"],
        },
      },
      data: {
        status: "echec",
        progressPercent: 0,
        errorCode: code,
        errorMessage: message,
        finishedAt: new Date(),
      },
    });
  }
}

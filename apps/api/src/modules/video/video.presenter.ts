import { Injectable } from "@nestjs/common";
import type { DownloadLink, VideoCadence, VideoItem } from "@camera-ftp/shared";
import type { Prisma } from "@prisma/client";
import { MinioStorageService } from "../../storage/minio-storage.service";
import type { videoInclude } from "./video.repository";

export type VideoRequestWithRelations = Prisma.TimelapseVideoGetPayload<{
  include: typeof videoInclude;
}>;

@Injectable()
export class VideoPresenter {
  constructor(private readonly storage: MinioStorageService) {}

  async present(record: VideoRequestWithRelations): Promise<VideoItem> {
    const objectKey = this.availableObjectKey(record);
    const videoUrl = objectKey ? await this.storage.playbackUrl(objectKey) : null;

    return {
      id: record.id,
      name: record.name,
      cameraId: record.cameraId,
      cameraName: record.camera.name,
      from: record.periodStart.toISOString(),
      to: record.periodEnd.toISOString(),
      cadence: record.fps as VideoCadence,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      imageCount: record.imageCount ?? 0,
      durationSeconds:
        (objectKey ? record.durationSeconds : null) ??
        Math.round((record.imageCount ?? 0) / Math.max(1, record.fps)),
      progressPercent: record.progressPercent,
      sizeBytes: objectKey && record.sizeBytes !== null ? Number(record.sizeBytes) : null,
      videoUrl,
      warning: this.warningFor(record),
    };
  }

  async downloadLink(record: VideoRequestWithRelations): Promise<DownloadLink | null> {
    const objectKey = this.availableObjectKey(record);
    if (!objectKey) return null;
    return this.storage.downloadLink(objectKey, videoFileName(record));
  }

  private availableObjectKey(record: VideoRequestWithRelations): string | null {
    return record.deletedAt === null ? record.objectKey : null;
  }

  /** Avertissement affiché au client : motif d’échec ou images manquantes (§9.5). */
  warningFor(record: VideoRequestWithRelations): string | null {
    if (record.status === "FAILED") {
      return record.errorMessage ?? "La génération de la vidéo a échoué.";
    }

    if (record.status === "COMPLETED_WITH_WARNINGS") {
      if (record.warning) return record.warning;
      if (record.missingImageCount > 0) {
        return `${record.missingImageCount} image${
          record.missingImageCount > 1 ? "s" : ""
        } manquante${record.missingImageCount > 1 ? "s" : ""} sur la période.`;
      }
      return "Certaines images sont manquantes sur la période.";
    }

    return null;
  }
}

function videoFileName(record: VideoRequestWithRelations): string {
  const name = record.name || record.camera.name;
  const safeName =
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "camera-ftp";
  return `video-${safeName}.mp4`;
}

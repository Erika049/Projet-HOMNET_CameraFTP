import { Injectable } from "@nestjs/common";
import type { DownloadLink, VideoCadence, VideoItem } from "@camera-ftp/shared";
import type { Prisma } from "@prisma/client";
import { MinioStorageService } from "../../storage/minio-storage.service";

export type VideoRequestWithRelations = Prisma.VideoRequestGetPayload<{
  include: {
    camera: { select: { name: true } };
    video: true;
  };
}>;

@Injectable()
export class VideoPresenter {
  constructor(private readonly storage: MinioStorageService) {}

  async present(record: VideoRequestWithRelations): Promise<VideoItem> {
    const video = this.availableVideo(record);
    const videoUrl = video ? await this.storage.playbackUrl(video.storageKey) : null;

    return {
      id: record.id,
      name: record.name ?? `Timelapse ${record.camera.name}`,
      cameraId: record.cameraId,
      cameraName: record.camera.name,
      from: record.periodStart.toISOString(),
      to: record.periodEnd.toISOString(),
      cadence: record.cadence as VideoCadence,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      imageCount: record.imageCount,
      durationSeconds:
        video?.durationSeconds ?? Math.round(record.imageCount / Math.max(1, record.cadence)),
      progressPercent: record.progressPercent,
      sizeBytes: video?.sizeBytes ?? null,
      videoUrl,
      warning: this.warningFor(record),
    };
  }

  async downloadLink(record: VideoRequestWithRelations): Promise<DownloadLink | null> {
    const video = this.availableVideo(record);
    if (!video) return null;
    return this.storage.downloadLink(video.storageKey, videoFileName(record));
  }

  private availableVideo(record: VideoRequestWithRelations) {
    return record.video && record.video.deletedAt === null ? record.video : null;
  }

  private warningFor(record: VideoRequestWithRelations): string | null {
    if (record.status === "echec") {
      return record.errorMessage ?? "La génération de la vidéo a échoué.";
    }

    if (record.status === "terminee_avec_avertissement") {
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
  const name = record.name ?? record.camera.name;
  const safeName =
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "camera-ftp";
  return `video-${safeName}.mp4`;
}

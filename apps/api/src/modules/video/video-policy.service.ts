import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  MAX_VIDEO_PERIOD_MS,
  type CreateVideoRequestInput,
  type VideoMissingRange,
  type VideoPreview,
  type VideoPreviewQuery,
} from "@camera-ftp/shared";
import type { VideoImage, VideoPolicyContext } from "./video.types";

const MAX_MISSING_RANGES = 5;
const DEFAULT_CAPTURE_INTERVAL_SECONDS = 3;

function ruleError(code: string, message: string, status = HttpStatus.UNPROCESSABLE_ENTITY): never {
  throw new HttpException({ code, message }, status);
}

@Injectable()
export class VideoPolicyService {
  buildPreview(input: VideoPreviewQuery, context: VideoPolicyContext): VideoPreview {
    this.assertCameraAccess(context);

    const from = Date.parse(input.from);
    const to = Date.parse(input.to);
    const images = this.imagesInPeriod(context.images, from, to);
    const existingVideo = this.existingVideoFor(context);

    return {
      imageCount: images.length,
      estimatedDurationSeconds: Math.round(images.length / input.cadence),
      missingRanges: this.findMissingRanges(
        images,
        context.camera.captureIntervalSeconds,
        input.from,
        input.to,
      ),
      existingVideo: existingVideo
        ? {
            id: existingVideo.id,
            name: existingVideo.name,
            cameraId: context.camera.id,
            cameraName: context.camera.name,
            from: existingVideo.from.toISOString(),
            to: existingVideo.to.toISOString(),
            cadence: existingVideo.cadence,
            status: existingVideo.status,
          }
        : null,
    };
  }

  assertCanCreate(input: CreateVideoRequestInput, context: VideoPolicyContext): void {
    this.assertCameraAccess(context);
    this.assertPeriod(input.from, input.to, context);

    const images = this.imagesInPeriod(
      context.images,
      Date.parse(input.from),
      Date.parse(input.to),
    );
    if (images.length === 0) {
      ruleError(
        "NO_IMAGES",
        "Aucune image n'est disponible sur cette période. Choisissez une autre plage horaire.",
      );
    }

    const existing = this.existingVideoFor(context);
    if (existing && !input.regenerate) {
      throw new ConflictException({
        code: "VIDEO_ALREADY_EXISTS",
        message: "Une vidéo existe déjà pour cette caméra et cette période.",
        details: { videoId: existing.id },
      });
    }

    if (
      context.quota.maxConcurrentGenerations !== null &&
      context.quota.activeGenerations >= context.quota.maxConcurrentGenerations
    ) {
      throw new HttpException(
        {
          code: "TOO_MANY_GENERATIONS",
          message: "Le nombre maximum de générations simultanées de votre offre est atteint.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (context.quota.maxVideos !== null && context.quota.totalVideos >= context.quota.maxVideos) {
      throw new HttpException(
        {
          code: "VIDEO_LIMIT_REACHED",
          message: "Vous avez atteint le nombre maximal de vidéos autorisées par votre offre.",
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  findMissingRanges(
    images: readonly VideoImage[],
    captureIntervalSeconds: number,
    from: string,
    to: string,
  ): VideoMissingRange[] {
    const threshold =
      Math.max(1, captureIntervalSeconds || DEFAULT_CAPTURE_INTERVAL_SECONDS) * 3_000;
    const ordered = this.imagesInPeriod(images, Date.parse(from), Date.parse(to)).sort(
      (left, right) => left.capturedAt.getTime() - right.capturedAt.getTime(),
    );
    const ranges: VideoMissingRange[] = [];

    for (let index = 1; index < ordered.length; index += 1) {
      const previous = ordered[index - 1];
      const current = ordered[index];
      if (!previous || !current) continue;

      const gap = current.capturedAt.getTime() - previous.capturedAt.getTime();
      if (gap > threshold) {
        ranges.push({
          from: previous.capturedAt.toISOString(),
          to: current.capturedAt.toISOString(),
        });
        if (ranges.length >= MAX_MISSING_RANGES) break;
      }
    }

    return ranges;
  }

  private assertCameraAccess(context: VideoPolicyContext): void {
    if (context.camera.clientId !== context.clientId) {
      throw new NotFoundException({
        code: "CAMERA_NOT_FOUND",
        message: "Cette caméra est introuvable.",
      });
    }
  }

  private assertPeriod(fromValue: string, toValue: string, context: VideoPolicyContext): void {
    const from = Date.parse(fromValue);
    const to = Date.parse(toValue);

    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      ruleError("INVALID_PERIOD", "La période demandée est invalide.");
    }
    if (to <= from) {
      ruleError("INVALID_PERIOD", "L'heure de fin doit être postérieure à l'heure de début.");
    }
    if (to - from > MAX_VIDEO_PERIOD_MS) {
      ruleError("PERIOD_TOO_LONG", "La période demandée ne peut pas dépasser 24 heures.");
    }
    if (to > context.now.getTime()) {
      ruleError("PERIOD_IN_FUTURE", "La période ne peut pas se terminer dans le futur.");
    }
    if (from < context.retentionStart.getTime()) {
      ruleError("PERIOD_UNAVAILABLE", "La période demandée n'est plus conservée pour votre offre.");
    }
  }

  private imagesInPeriod(images: readonly VideoImage[], from: number, to: number): VideoImage[] {
    return images.filter((image) => {
      const capturedAt = image.capturedAt.getTime();
      return image.available && capturedAt >= from && capturedAt <= to;
    });
  }

  private existingVideoFor(context: VideoPolicyContext) {
    const video = context.existingVideo;
    if (!video || video.status === "FAILED" || video.status === "CANCELLED") return null;
    return video;
  }
}

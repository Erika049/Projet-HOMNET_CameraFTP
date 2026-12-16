import { HttpStatus, Inject, Injectable, Optional } from "@nestjs/common";
import {
  type CreateVideoRequestInput,
  effectiveVideoPeriodHours,
  type VideoPreview,
  type VideoPreviewQuery,
  type VideoStatus,
} from "@camera-ftp/shared";
import { AppException, notFound } from "../../common/errors";
import { VideoPolicyService } from "./video-policy.service";
import { VIDEO_JOB_QUEUE, type VideoJobQueue } from "./video.queue";
import { VideoRepository, type VideoPolicySnapshot } from "./video.repository";
import type { VideoPolicyContext } from "./video.types";

@Injectable()
export class VideoService {
  constructor(
    private readonly policy: VideoPolicyService,
    private readonly repository: VideoRepository,
    @Optional()
    @Inject(VIDEO_JOB_QUEUE)
    private readonly queue?: VideoJobQueue,
  ) {}

  async preview(clientId: string, input: VideoPreviewQuery): Promise<VideoPreview> {
    const snapshot = await this.loadSnapshot(clientId, input);
    return this.policy.buildPreview(input, this.buildContext(clientId, snapshot, input));
  }

  async create(
    clientId: string,
    input: CreateVideoRequestInput,
  ): Promise<{ id: string; status: VideoStatus }> {
    const snapshot = await this.loadSnapshot(clientId, input);
    const context = this.buildContext(clientId, snapshot, input);
    this.policy.assertCanCreate(input, context);

    if (!this.queue) throw queueUnavailable();

    const request = await this.repository.createRequest({
      clientId,
      cameraId: input.cameraId,
      name: input.name ?? `Timelapse du ${input.from.slice(0, 10)}`,
      from: new Date(input.from),
      to: new Date(input.to),
      cadence: input.cadence,
      imageCount: snapshot.images.length,
    });

    try {
      await this.queue.enqueue({
        requestId: request.id,
        clientId,
        cameraId: input.cameraId,
        from: input.from,
        to: input.to,
        fps: input.cadence,
      });
    } catch {
      await this.repository
        .markQueueFailed(
          request.id,
          "VIDEO_QUEUE_UNAVAILABLE",
          "La demande n'a pas pu être transmise au service de génération.",
        )
        .catch(() => undefined);
      throw queueUnavailable();
    }

    return { id: request.id, status: "PENDING" };
  }

  async list(clientId: string, page = 1, limit = 20, status?: VideoStatus) {
    const safePage = Math.max(1, Math.trunc(page));
    const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit)));
    return this.repository.listRequests({
      clientId,
      page: safePage,
      limit: safeLimit,
      status,
    });
  }

  async get(clientId: string, requestId: string) {
    const request = await this.repository.findRequest(clientId, requestId);
    if (!request) throw notFound("VIDEO_NOT_FOUND", "Cette vidéo est introuvable.");
    return request;
  }

  async remove(clientId: string, requestId: string): Promise<void> {
    const deleted = await this.repository.deleteRequest(clientId, requestId);
    if (!deleted) {
      throw notFound("VIDEO_NOT_FOUND", "Cette vidéo est introuvable ou en cours de génération.");
    }
  }

  private async loadSnapshot(
    clientId: string,
    input: { cameraId: string; from: string; to: string },
  ): Promise<VideoPolicySnapshot> {
    return this.repository.loadPolicySnapshot(
      clientId,
      input.cameraId,
      new Date(input.from),
      new Date(input.to),
    );
  }

  private buildContext(
    clientId: string,
    snapshot: VideoPolicySnapshot,
    input: { from: string; to: string },
  ): VideoPolicyContext {
    if (!snapshot.camera) throw notFound("CAMERA_NOT_FOUND", "Cette caméra est introuvable.");

    return {
      clientId,
      camera: snapshot.camera,
      images: snapshot.images,
      existingVideo: snapshot.existingVideo,
      quota: snapshot.quota,
      retentionStart: retentionStart(new Date(), snapshot.retentionDays),
      maxPeriodHours: effectiveVideoPeriodHours(snapshot.maxPeriodHours),
      now: new Date(),
    };
  }
}

const DAY_MS = 86_400_000;
/** Douala : UTC+1 toute l'année. */
const DOUALA_OFFSET_MS = 3_600_000;

/**
 * Début de la période accessible : minuit (heure de Douala) il y a N jours, N = conservation
 * courante + prolongation de l'offre. Même fenêtre que la galerie de l'espace client.
 */
export function retentionStart(now: Date, retentionDays: number): Date {
  const local = new Date(now.getTime() + DOUALA_OFFSET_MS);
  const todayStart =
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - DOUALA_OFFSET_MS;
  return new Date(todayStart - retentionDays * DAY_MS);
}

function queueUnavailable(): AppException {
  return new AppException(
    "VIDEO_QUEUE_UNAVAILABLE",
    "Le service de génération vidéo est temporairement indisponible. Réessayez dans quelques minutes.",
    HttpStatus.SERVICE_UNAVAILABLE,
  );
}

import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import {
  VIDEO_CADENCES,
  type TimelapseJobData,
  type VideoCadence,
  type VideoEvent,
  type VideoStatus,
} from "@camera-ftp/shared";
import {
  buildFfmpegArgs,
  buildTimelapsePlan,
  renderConcatFile,
  type TimelapseFrame,
} from "./timelapse-plan";

const DOWNLOAD_BATCH_SIZE = 8;
const VIDEO_CONTENT_TYPE = "video/mp4";
const FALLBACK_FRAME_EXTENSION = ".jpg";
const FRAME_EXTENSIONS = new Set([".jpg", ".jpeg", ".png"]);
/**
 * Motifs d'échec présentés au client (cahier des charges §9.5 : motif compréhensible). Le détail
 * technique reste dans les journaux du worker pour HOMNET.
 */
export const TIMELAPSE_FAILURES = {
  ENGINE_UNAVAILABLE: {
    code: "VIDEO_ENGINE_UNAVAILABLE",
    message:
      "Le service de montage vidéo est momentanément indisponible. L'équipe HOMNET est prévenue ; vous pourrez relancer la demande.",
  },
  IMAGES_UNREADABLE: {
    code: "IMAGES_UNREADABLE",
    message:
      "Certaines images de la période n'ont pas pu être lues. Vous pouvez relancer la demande.",
  },
  ENCODING_FAILED: {
    code: "TIMELAPSE_FAILED",
    message: "Le montage de la vidéo a échoué. Vous pouvez relancer la demande.",
  },
} as const;

/** FFmpeg absent ou non exécutable : rejouer la tâche ne changerait rien. */
export class TimelapseEngineUnavailableError extends Error {
  override name = "TimelapseEngineUnavailableError";
}

class ImageDownloadError extends Error {
  override name = "ImageDownloadError";
}

export type TimelapseSourceImage = {
  id: string;
  capturedAt: Date;
  storageKey: string;
};

export type TimelapseRequest = {
  id: string;
  clientId: string;
  cameraId: string;
  from: Date;
  to: Date;
  cadence: number;
  status: VideoStatus;
  captureIntervalSeconds: number;
};

export type LoadedTimelapseJob = {
  request: TimelapseRequest;
  images: readonly TimelapseSourceImage[];
};

export type TimelapseCompletion = {
  clientId: string;
  cameraId: string;
  status: "COMPLETED" | "COMPLETED_WITH_WARNINGS";
  storageKey: string;
  durationSeconds: number;
  sizeBytes: number;
  imageCount: number;
  missingImageCount: number;
};

export type TimelapseJobResult = {
  status: "COMPLETED" | "COMPLETED_WITH_WARNINGS" | "FAILED" | "ignoree";
  frameCount: number;
  storageKey: string | null;
};

export interface TimelapseJobRepository {
  load(requestId: string, clientId: string, cameraId: string): Promise<LoadedTimelapseJob | null>;
  markRunning(requestId: string): Promise<boolean>;
  markCompleted(requestId: string, completion: TimelapseCompletion): Promise<void>;
  markFailed(requestId: string, code: string, message: string): Promise<void>;
  /** Erreur passagère avant une nouvelle tentative : la demande redevient « en attente ». */
  markRetrying(requestId: string): Promise<void>;
}

/** Fin de génération signalée à l'API, qui prévient le client (§9.4). */
export interface TimelapseEvents {
  send(event: VideoEvent): Promise<void>;
}

export type TimelapseAttempt = {
  /** Dernière tentative autorisée : un échec devient définitif et le client est prévenu. */
  final: boolean;
};

export interface TimelapseObjectStorage {
  downloadObject(objectKey: string, destinationPath: string): Promise<void>;
  uploadFile(sourcePath: string, objectKey: string, contentType: string): Promise<void>;
}

export interface TimelapseEncoder {
  encode(args: readonly string[]): Promise<void>;
}

export type TimelapseProcessorOptions = {
  tempRoot?: string;
};

export class TimelapseProcessor {
  private readonly tempRoot: string;

  constructor(
    private readonly repository: TimelapseJobRepository,
    private readonly storage: TimelapseObjectStorage,
    private readonly encoder: TimelapseEncoder,
    private readonly events: TimelapseEvents,
    options: TimelapseProcessorOptions = {},
  ) {
    this.tempRoot = options.tempRoot ?? tmpdir();
  }

  async process(
    data: TimelapseJobData,
    attempt: TimelapseAttempt = { final: true },
  ): Promise<TimelapseJobResult> {
    const loaded = await this.repository.load(data.requestId, data.clientId, data.cameraId);
    if (!loaded) {
      throw new Error(`Demande vidéo ${data.requestId} introuvable pour ce client.`);
    }

    const { request, images } = loaded;
    if (
      request.status === "COMPLETED" ||
      request.status === "COMPLETED_WITH_WARNINGS" ||
      request.status === "CANCELLED"
    ) {
      return { status: "ignoree", frameCount: 0, storageKey: null };
    }

    const claimed = await this.repository.markRunning(request.id);
    if (!claimed) {
      return { status: "ignoree", frameCount: 0, storageKey: null };
    }

    const cadence = findCadence(request.cadence);
    if (cadence === null) {
      return this.fail(request.id, {
        code: "INVALID_VIDEO_CADENCE",
        message: "La cadence vidéo demandée est invalide.",
      });
    }

    if (images.length === 0) {
      // Images supprimées entre la demande et son traitement (fin de conservation).
      return this.fail(request.id, {
        code: "NO_IMAGES",
        message: "Aucune image n'est plus disponible sur cette période.",
      });
    }

    const plan = buildTimelapsePlan(
      images.map((image) => ({
        id: image.id,
        capturedAt: image.capturedAt.toISOString(),
        objectKey: image.storageKey,
      })),
      cadence,
      request.captureIntervalSeconds,
    );

    if (plan.frames.length === 0) {
      return this.fail(request.id, {
        code: "NO_IMAGES",
        message: "Aucune image exploitable n'est disponible sur cette période.",
      });
    }

    const storageKey = videoStorageKey(request);
    const tempDirectory = await mkdtemp(join(this.tempRoot, "timelapse-"));

    try {
      const localFrames = await this.downloadFrames(plan.frames, tempDirectory);
      const concatFilePath = join(tempDirectory, "frames.ffconcat");
      const outputPath = join(tempDirectory, "video.mp4");

      await writeFile(concatFilePath, renderConcatFile(localFrames, cadence), "utf8");
      await this.encoder.encode(buildFfmpegArgs(concatFilePath, outputPath, cadence));

      const output = await stat(outputPath);
      if (output.size === 0) {
        throw new Error("Le fichier vidéo produit est vide.");
      }

      const missingImageCount = Math.max(
        0,
        expectedImageCount(request.from, request.to, request.captureIntervalSeconds) -
          plan.frameCount,
      );
      const status = missingImageCount > 0 ? "COMPLETED_WITH_WARNINGS" : "COMPLETED";

      await this.storage.uploadFile(outputPath, storageKey, VIDEO_CONTENT_TYPE);
      await this.repository.markCompleted(request.id, {
        clientId: request.clientId,
        cameraId: request.cameraId,
        status,
        storageKey,
        durationSeconds: Math.max(1, Math.round(plan.durationSeconds)),
        sizeBytes: output.size,
        imageCount: plan.frameCount,
        missingImageCount,
      });
      await this.notify({ kind: "READY", requestId: request.id });

      return { status, frameCount: plan.frameCount, storageKey };
    } catch (error) {
      const engineDown = error instanceof TimelapseEngineUnavailableError;
      if (engineDown || attempt.final) {
        const failure = engineDown
          ? TIMELAPSE_FAILURES.ENGINE_UNAVAILABLE
          : error instanceof ImageDownloadError
            ? TIMELAPSE_FAILURES.IMAGES_UNREADABLE
            : TIMELAPSE_FAILURES.ENCODING_FAILED;
        await this.repository
          .markFailed(request.id, failure.code, failure.message)
          .catch(() => undefined);
        await this.notify({ kind: "FAILED", requestId: request.id });
      } else {
        await this.repository.markRetrying(request.id).catch(() => undefined);
      }
      throw error;
    } finally {
      await rm(tempDirectory, { recursive: true, force: true });
    }
  }

  /** Échec définitif connu d'avance : motif enregistré, client prévenu, pas de nouvelle tentative. */
  private async fail(
    requestId: string,
    failure: { code: string; message: string },
  ): Promise<TimelapseJobResult> {
    await this.repository.markFailed(requestId, failure.code, failure.message);
    await this.notify({ kind: "FAILED", requestId });
    return { status: "FAILED", frameCount: 0, storageKey: null };
  }

  /** Un échec de signalement ne remet pas en cause la vidéo produite ni l'état enregistré. */
  private async notify(event: VideoEvent): Promise<void> {
    try {
      await this.events.send(event);
    } catch (error) {
      console.error("Fin de génération vidéo non signalée.", (error as Error).message);
    }
  }

  private async downloadFrames(
    frames: readonly TimelapseFrame[],
    tempDirectory: string,
  ): Promise<TimelapseFrame[]> {
    const localFrames: TimelapseFrame[] = [];

    for (let start = 0; start < frames.length; start += DOWNLOAD_BATCH_SIZE) {
      const batch = frames.slice(start, start + DOWNLOAD_BATCH_SIZE);
      const downloaded = await Promise.all(
        batch.map(async (frame, offset) => {
          const destination = join(tempDirectory, localFrameName(frame, start + offset));
          try {
            await this.storage.downloadObject(frame.objectKey, destination);
          } catch (error) {
            throw new ImageDownloadError(
              `Image ${frame.objectKey} illisible : ${(error as Error).message}`,
            );
          }
          return { ...frame, objectKey: destination };
        }),
      );
      localFrames.push(...downloaded);
    }

    return localFrames;
  }
}

function findCadence(value: number): VideoCadence | null {
  return VIDEO_CADENCES.find((cadence) => cadence === value) ?? null;
}

function localFrameName(frame: TimelapseFrame, index: number): string {
  const extension = extname(frame.objectKey).toLowerCase();
  const safeExtension = FRAME_EXTENSIONS.has(extension) ? extension : FALLBACK_FRAME_EXTENSION;
  return `frame-${String(index).padStart(6, "0")}${safeExtension}`;
}

function expectedImageCount(from: Date, to: Date, captureIntervalSeconds: number): number {
  const intervalMs = Math.max(1, captureIntervalSeconds) * 1_000;
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / intervalMs) + 1);
}

function videoStorageKey(request: TimelapseRequest): string {
  return `clients/${request.clientId}/videos/${request.id}.mp4`;
}

import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import {
  VIDEO_CADENCES,
  type TimelapseJobData,
  type VideoCadence,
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
const FAILED_ERROR_CODE = "TIMELAPSE_FAILED";
const FAILED_ERROR_MESSAGE = "La génération de la vidéo a échoué.";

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
  status: "terminee" | "terminee_avec_avertissement";
  storageKey: string;
  durationSeconds: number;
  sizeBytes: number;
  imageCount: number;
  missingImageCount: number;
};

export type TimelapseJobResult = {
  status: "terminee" | "terminee_avec_avertissement" | "echec" | "ignoree";
  frameCount: number;
  storageKey: string | null;
};

export interface TimelapseJobRepository {
  load(requestId: string, clientId: string, cameraId: string): Promise<LoadedTimelapseJob | null>;
  markRunning(requestId: string): Promise<boolean>;
  markCompleted(requestId: string, completion: TimelapseCompletion): Promise<void>;
  markFailed(requestId: string, code: string, message: string): Promise<void>;
}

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
    options: TimelapseProcessorOptions = {},
  ) {
    this.tempRoot = options.tempRoot ?? tmpdir();
  }

  async process(data: TimelapseJobData): Promise<TimelapseJobResult> {
    const loaded = await this.repository.load(data.requestId, data.clientId, data.cameraId);
    if (!loaded) {
      throw new Error(`Demande vidéo ${data.requestId} introuvable pour ce client.`);
    }

    const { request, images } = loaded;
    if (
      request.status === "terminee" ||
      request.status === "terminee_avec_avertissement" ||
      request.status === "annulee"
    ) {
      return { status: "ignoree", frameCount: 0, storageKey: null };
    }

    const claimed = await this.repository.markRunning(request.id);
    if (!claimed) {
      return { status: "ignoree", frameCount: 0, storageKey: null };
    }

    const cadence = findCadence(request.cadence);
    if (cadence === null) {
      await this.repository.markFailed(
        request.id,
        "INVALID_VIDEO_CADENCE",
        "La cadence vidéo demandée est invalide.",
      );
      return { status: "echec", frameCount: 0, storageKey: null };
    }

    if (images.length === 0) {
      await this.repository.markFailed(
        request.id,
        "NO_IMAGES",
        "Aucune image n'est disponible sur cette période.",
      );
      return { status: "echec", frameCount: 0, storageKey: null };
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
      await this.repository.markFailed(
        request.id,
        "NO_IMAGES",
        "Aucune image exploitable n'est disponible sur cette période.",
      );
      return { status: "echec", frameCount: 0, storageKey: null };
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
      const status = missingImageCount > 0 ? "terminee_avec_avertissement" : "terminee";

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

      return { status, frameCount: plan.frameCount, storageKey };
    } catch (error) {
      await this.repository
        .markFailed(request.id, FAILED_ERROR_CODE, FAILED_ERROR_MESSAGE)
        .catch(() => undefined);
      throw error;
    } finally {
      await rm(tempDirectory, { recursive: true, force: true });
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
          await this.storage.downloadObject(frame.objectKey, destination);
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

import { mkdtemp, rm, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { ZipArchive, type ArchiverError } from "archiver";
import {
  EXPORT_DOWNLOAD_WINDOW_DAYS,
  type ExportJobData,
} from "@camera-ftp/shared";

const DAY_MS = 86_400_000;
const DOWNLOAD_BATCH_SIZE = 8;
const ZIP_CONTENT_TYPE = "application/zip";
const FALLBACK_FRAME_EXTENSION = ".jpg";
const FRAME_EXTENSIONS = new Set([".jpg", ".jpeg", ".png"]);
const FAILED_ERROR_CODE = "EXPORT_FAILED";
const FAILED_ERROR_MESSAGE = "La préparation de l'export a échoué.";

export type ExportSourceImage = {
  id: string;
  capturedAt: Date | null;
  receivedAt: Date;
  objectKey: string;
  format: string;
  width: number;
  height: number;
  sizeBytes: number;
  cameraName: string;
};

export type ExportRequestRecord = {
  id: string;
  clientId: string;
  cameraId: string | null;
  periodStart: Date;
  periodEnd: Date;
  origin: string;
  status: string;
};

export type LoadedExportJob = {
  request: ExportRequestRecord;
  images: readonly ExportSourceImage[];
};

export type ExportCompletion = {
  clientId: string;
  storageKey: string;
  sizeBytes: number;
  imageCount: number;
};

export type ExportJobResult = {
  status: "READY" | "FAILED" | "ignoree";
  imageCount: number;
  storageKey: string | null;
};

export interface ExportJobRepository {
  load(exportRequestId: string): Promise<LoadedExportJob | null>;
  markProcessing(exportRequestId: string): Promise<boolean>;
  markReady(exportRequestId: string, completion: ExportCompletion): Promise<void>;
  markFailed(exportRequestId: string, code: string, message: string): Promise<void>;
  expireStale(now: Date): Promise<number>;
  recordAudit(entry: {
    action: "export.prepared" | "export.failed";
    clientId: string;
    exportRequestId: string;
    metadata: Record<string, unknown>;
  }): Promise<void>;
}

export interface ExportObjectStorage {
  downloadObject(objectKey: string, destinationPath: string): Promise<void>;
  uploadFile(sourcePath: string, objectKey: string, contentType: string): Promise<void>;
}

export type ExportProcessorOptions = {
  tempRoot?: string;
  downloadWindowDays?: number;
};

/**
 * Prépare l'archive ZIP d'une demande d'export validée (CON-05, §10.6) :
 * rassemble les images de la période, produit l'archive dans MinIO, passe la
 * demande à READY avec une fenêtre de téléchargement limitée, puis historise.
 */
export class ExportProcessor {
  private readonly tempRoot: string;
  private readonly downloadWindowDays: number;

  constructor(
    private readonly repository: ExportJobRepository,
    private readonly storage: ExportObjectStorage,
    options: ExportProcessorOptions = {},
  ) {
    this.tempRoot = options.tempRoot ?? tmpdir();
    this.downloadWindowDays = options.downloadWindowDays ?? EXPORT_DOWNLOAD_WINDOW_DAYS;
  }

  async process(data: ExportJobData): Promise<ExportJobResult> {
    await this.repository.expireStale(new Date()).catch(() => 0);

    const loaded = await this.repository.load(data.exportRequestId);
    if (!loaded) {
      throw new Error(`Demande d'export ${data.exportRequestId} introuvable.`);
    }

    const { request, images } = loaded;
    if (request.status === "READY" || request.status === "REJECTED") {
      return { status: "ignoree", imageCount: 0, storageKey: null };
    }

    const claimed = await this.repository.markProcessing(request.id);
    if (!claimed) {
      return { status: "ignoree", imageCount: 0, storageKey: null };
    }

    if (images.length === 0) {
      await this.fail(request.id, request.clientId, "NO_IMAGES", "Aucune image sur la période.");
      return { status: "FAILED", imageCount: 0, storageKey: null };
    }

    const storageKey = `clients/${request.clientId}/exports/${request.id}.zip`;
    const tempDirectory = await mkdtemp(join(this.tempRoot, "export-"));

    try {
      const localImages = await this.downloadImages(images, tempDirectory);
      const archivePath = join(tempDirectory, "archive.zip");
      await this.buildArchive(localImages, archivePath);

      const output = await stat(archivePath);
      if (output.size === 0) {
        throw new Error("L'archive produite est vide.");
      }

      await this.storage.uploadFile(archivePath, storageKey, ZIP_CONTENT_TYPE);
      await this.repository.markReady(request.id, {
        clientId: request.clientId,
        storageKey,
        sizeBytes: output.size,
        imageCount: images.length,
      });
      await this.repository.recordAudit({
        action: "export.prepared",
        clientId: request.clientId,
        exportRequestId: request.id,
        metadata: {
          origin: request.origin,
          imageCount: images.length,
          sizeBytes: output.size,
        },
      });

      return { status: "READY", imageCount: images.length, storageKey };
    } catch (error) {
      await this.fail(request.id, request.clientId, FAILED_ERROR_CODE, FAILED_ERROR_MESSAGE);
      throw error;
    } finally {
      await rm(tempDirectory, { recursive: true, force: true });
    }
  }

  private async fail(
    exportRequestId: string,
    clientId: string,
    code: string,
    message: string,
  ): Promise<void> {
    await this.repository.markFailed(exportRequestId, code, message).catch(() => undefined);
    await this.repository
      .recordAudit({
        action: "export.failed",
        clientId,
        exportRequestId,
        metadata: { code },
      })
      .catch(() => undefined);
  }

  private async downloadImages(
    images: readonly ExportSourceImage[],
    tempDirectory: string,
  ): Promise<ExportSourceImage[]> {
    const local: ExportSourceImage[] = [];
    for (let start = 0; start < images.length; start += DOWNLOAD_BATCH_SIZE) {
      const batch = images.slice(start, start + DOWNLOAD_BATCH_SIZE);
      const downloaded = await Promise.all(
        batch.map(async (image, offset) => {
          const destination = join(tempDirectory, localImageName(image, start + offset));
          await this.storage.downloadObject(image.objectKey, destination);
          return { ...image, objectKey: destination };
        }),
      );
      local.push(...downloaded);
    }
    return local;
  }

  private async buildArchive(images: readonly ExportSourceImage[], archivePath: string): Promise<void> {
    const archive = new ZipArchive({ zlib: { level: 0 } });
    const destination = createWriteStream(archivePath);
    const finished = new Promise<void>((resolve, reject) => {
      destination.on("finish", () => resolve());
      destination.on("error", reject);
      archive.on("error", reject);
    });
    archive.pipe(destination);

    for (const [index, image] of images.entries()) {
      archive.append(image.objectKey, {
        name: `${String(index + 1).padStart(3, "0")}-${archiveEntryName(image)}`,
      });
    }

    archive.append(
      JSON.stringify(
        images.map((image) => ({
          id: image.id,
          camera: image.cameraName,
          capturedAt: (image.capturedAt ?? image.receivedAt).toISOString(),
          format: image.format,
          width: image.width,
          height: image.height,
          sizeBytes: image.sizeBytes,
        })),
        null,
        2,
      ),
      { name: "manifest.json" },
    );

    await Promise.all([archive.finalize(), finished]);
  }
}

function archiveEntryName(image: ExportSourceImage): string {
  const date = (image.capturedAt ?? image.receivedAt).toISOString().replace(/[:.]/g, "-");
  const camera =
    image.cameraName
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "camera";
  const extension = extname(image.objectKey).toLowerCase();
  const safeExtension = FRAME_EXTENSIONS.has(extension) ? extension : FALLBACK_FRAME_EXTENSION;
  return `${camera}-${date}${safeExtension}`;
}

function localImageName(image: ExportSourceImage, index: number): string {
  const extension = extname(image.objectKey).toLowerCase();
  const safeExtension = FRAME_EXTENSIONS.has(extension) ? extension : FALLBACK_FRAME_EXTENSION;
  return `image-${String(index).padStart(6, "0")}${safeExtension}`;
}

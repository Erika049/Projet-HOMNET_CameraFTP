import { Injectable, Logger } from "@nestjs/common";
import type { RetentionStage } from "@prisma/client";
import sharp from "sharp";
import {
  EXPORT_IN_PROGRESS,
  isUnderProtection,
  PROTECTING_EVIDENCE,
  type ProtectedPeriod,
} from "../../common/retention/data-guards";
import { SYSTEM_META } from "../../common/request-meta";
import { readRetentionSettings } from "../../common/settings/retention-settings";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";

const DAY_MS = 86_400_000;
const DOUALA_OFFSET_MS = 3_600_000;
/** Dossiers sortis de l'accès du client (CON-01) : leurs originaux sont remplacés. */
const COMPRESSIBLE: RetentionStage[] = ["END_OF_RETENTION", "GRACE"];
const FOLDERS_PER_PASS = 50;
const IMAGE_BATCH = 40;
const CONCURRENCY = 4;
/** Suffixe des copies compressées : distingue une copie d'un original dans MinIO. */
export const COMPRESSED_SUFFIX = ".compressed.jpg";

/** `clients/…/2026/12/01/cam_0001.png` → `clients/…/2026/12/01/cam_0001.compressed.jpg`. */
export function compressedKeyFor(objectKey: string): string {
  return objectKey.replace(/\.[^./]*$/, "") + COMPRESSED_SUFFIX;
}

/**
 * Réencode une image en JPEG à la qualité donnée, à résolution identique. Les métadonnées
 * (EXIF : date de capture, appareil) sont conservées pour ne pas appauvrir la preuve.
 */
export function compressToJpeg(original: Buffer, quality: number): Promise<Buffer> {
  return sharp(original, { failOn: "error" })
    .keepMetadata()
    .jpeg({ quality, mozjpeg: true })
    .toBuffer();
}

export interface CompressionRunResult {
  /** Dossiers parcourus. */
  folders: number;
  /** Originaux remplacés par leur copie compressée. */
  compressed: number;
  /** Originaux gardés tels quels : la compression ne les allégeait pas. */
  unchanged: number;
  /** Originaux gardés car couverts par une protection des preuves. */
  protected: number;
  /** Dossiers reportés : un export en cours lit leurs originaux. */
  postponed: number;
  /** Octets libérés. */
  savedBytes: number;
  /** Images en échec (fichier illisible, MinIO indisponible) : reprises au passage suivant. */
  failed: number;
}

interface FolderRow {
  id: string;
  clientId: string;
  cameraId: string;
  day: Date;
  camera: { name: string };
}

interface ImageRow {
  id: bigint;
  receivedAt: Date;
  capturedAt: Date | null;
  objectKey: string;
  sizeBytes: number;
}

type ImageOutcome = "COMPRESSED" | "UNCHANGED" | "SKIPPED" | "FAILED";

/**
 * Compression des images anciennes (CON-03, cahier des charges §10.3).
 *
 * Quand un dossier sort de l'accès du client (étapes END_OF_RETENTION et GRACE du moteur de
 * conservation), chaque original est remplacé par une copie JPEG de même résolution, à la
 * qualité réglée dans Paramètres → Conservation (60 par défaut) ; décision de l'utilisatrice
 * du 2026-12-31. L'original est conservé :
 * - tant qu'une protection des preuves demandée ou en vigueur couvre l'image ;
 * - tant qu'un export non terminé du client porte sur la période (dossier reporté) ;
 * - si la copie n'est pas plus légère (image déjà très compressée).
 *
 * Après remplacement, `objectKey` et `compressedKey` désignent la copie (suffixe
 * `.compressed.jpg`), `sizeBytes` sa taille ; `sha256` reste l'empreinte de l'original reçu.
 * Ordre : copie déposée, ligne mise à jour sous condition, original supprimé. Une interruption
 * laisse au pire une copie ou un original orphelin, jamais une ligne sans fichier.
 */
@Injectable()
export class RetentionCompressionService {
  private readonly logger = new Logger(RetentionCompressionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MinioService,
    private readonly settings: PlatformSettingsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * `budgetMs` : durée au-delà de laquelle le passage s'arrête proprement entre deux lots ;
   * `clientIds` : limite le passage à ces clients (relance ciblée, tests).
   */
  async run(
    now = new Date(),
    budgetMs = 8 * 60_000,
    scope: { clientIds?: string[] } = {},
  ): Promise<CompressionRunResult> {
    const deadline = Date.now() + budgetMs;
    const quality = (await readRetentionSettings(this.settings)).compressionQuality;
    const result: CompressionRunResult = {
      folders: 0,
      compressed: 0,
      unchanged: 0,
      protected: 0,
      postponed: 0,
      savedBytes: 0,
      failed: 0,
    };
    // Les moins récemment traités d'abord : un dossier dont toutes les images restantes sont
    // protégées repasse en fin de file et ne bloque pas les autres.
    const folders: FolderRow[] = await this.prisma.dayFolder.findMany({
      where: {
        deletedAt: null,
        compressedAt: null,
        retentionStage: { in: COMPRESSIBLE },
        ...(scope.clientIds ? { clientId: { in: scope.clientIds } } : {}),
      },
      orderBy: { updatedAt: "asc" },
      take: FOLDERS_PER_PASS,
      select: {
        id: true,
        clientId: true,
        cameraId: true,
        day: true,
        camera: { select: { name: true } },
      },
    });
    for (const folder of folders) {
      if (Date.now() >= deadline) break;
      result.folders += 1;
      try {
        await this.compressFolder(folder, quality, now, deadline, result);
      } catch (error) {
        this.logger.error(
          `Compression du dossier ${folder.id} interrompue : ${(error as Error).message}`,
        );
      }
    }
    return result;
  }

  private async compressFolder(
    folder: FolderRow,
    quality: number,
    now: Date,
    deadline: number,
    result: CompressionRunResult,
  ): Promise<void> {
    const dayStart = new Date(folder.day.getTime() - DOUALA_OFFSET_MS);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    const overlapsDay = { periodStart: { lt: dayEnd }, periodEnd: { gte: dayStart } };

    const exports = await this.prisma.exportRequest.count({
      where: {
        clientId: folder.clientId,
        status: { in: EXPORT_IN_PROGRESS },
        OR: [{ cameraId: folder.cameraId }, { cameraId: null }],
        ...overlapsDay,
      },
    });
    if (exports > 0) {
      result.postponed += 1;
      await this.touch(folder.id, new Date(), null);
      return;
    }
    const protections: ProtectedPeriod[] = await this.prisma.evidenceProtection.findMany({
      where: {
        clientId: folder.clientId,
        cameraId: folder.cameraId,
        status: { in: PROTECTING_EVIDENCE },
        ...overlapsDay,
      },
      select: { periodStart: true, periodEnd: true },
    });

    const tally = { compressed: 0, unchanged: 0, protected: 0, failed: 0, before: 0, after: 0 };
    let cursor: bigint | undefined;
    let complete = true;
    for (;;) {
      if (Date.now() >= deadline) {
        complete = false;
        break;
      }
      const images: ImageRow[] = await this.prisma.image.findMany({
        where: {
          folderId: folder.id,
          status: "AVAILABLE",
          compressedKey: null,
          ...(cursor === undefined ? {} : { id: { gt: cursor } }),
        },
        orderBy: { id: "asc" },
        take: IMAGE_BATCH,
        select: { id: true, receivedAt: true, capturedAt: true, objectKey: true, sizeBytes: true },
      });
      const last = images[images.length - 1];
      if (!last) break;
      cursor = last.id;

      const candidates = images.filter((image) => !isUnderProtection(image, protections));
      tally.protected += images.length - candidates.length;
      const outcomes = await mapWithConcurrency(candidates, CONCURRENCY, (image) =>
        this.compressImage(folder.id, image, quality),
      );
      for (const { outcome, before, after } of outcomes) {
        if (outcome === "COMPRESSED") {
          tally.compressed += 1;
          tally.before += before;
          tally.after += after;
        } else if (outcome === "UNCHANGED") tally.unchanged += 1;
        else if (outcome === "FAILED") tally.failed += 1;
      }
      if (images.length < IMAGE_BATCH) break;
    }

    const saved = tally.before - tally.after;
    const done = complete && tally.protected === 0 && tally.failed === 0;
    await this.touch(folder.id, new Date(), done ? now : null);

    result.compressed += tally.compressed;
    result.unchanged += tally.unchanged;
    result.protected += tally.protected;
    result.failed += tally.failed;
    result.savedBytes += saved;

    if (tally.compressed + tally.unchanged > 0) {
      await this.audit.recordSafely({
        action: "retention.folder_compressed",
        actor: SYSTEM_ACTOR,
        meta: SYSTEM_META,
        clientId: folder.clientId,
        target: {
          type: "day_folder",
          id: folder.id,
          label: `${folder.camera.name} · ${folder.day.toISOString().slice(0, 10)}`,
        },
        metadata: {
          quality,
          compressed: tally.compressed,
          unchanged: tally.unchanged,
          protected: tally.protected,
          failed: tally.failed,
          bytesBefore: tally.before,
          bytesAfter: tally.after,
          complete: done,
        },
      });
    }
  }

  private async compressImage(
    folderId: string,
    image: ImageRow,
    quality: number,
  ): Promise<{ outcome: ImageOutcome; before: number; after: number }> {
    const none = { before: 0, after: 0 };
    // L'original n'est jamais réécrit : la ligne ne change que si elle est encore intacte.
    const stillOriginal = {
      id: image.id,
      receivedAt: image.receivedAt,
      status: "AVAILABLE" as const,
      compressedKey: null,
      objectKey: image.objectKey,
    };
    try {
      const original = await this.storage.getObjectBuffer(image.objectKey);
      const copy = await compressToJpeg(original, quality);
      if (copy.length >= original.length) {
        await this.prisma.image.updateMany({
          where: stillOriginal,
          data: { compressedKey: image.objectKey },
        });
        return { outcome: "UNCHANGED", ...none };
      }
      const copyKey = compressedKeyFor(image.objectKey);
      await this.storage.putObject(copyKey, copy, "image/jpeg");
      const replaced = await this.prisma.$transaction(async (db) => {
        const updated = await db.image.updateMany({
          where: stillOriginal,
          data: {
            objectKey: copyKey,
            compressedKey: copyKey,
            sizeBytes: copy.length,
            format: "JPEG",
          },
        });
        if (updated.count !== 1) return false;
        await db.dayFolder.update({
          where: { id: folderId },
          data: { totalBytes: { decrement: BigInt(image.sizeBytes - copy.length) } },
        });
        return true;
      });
      if (!replaced) {
        // Image supprimée ou déjà traitée entre-temps : la copie déposée est retirée.
        await this.storage.removeObject(copyKey);
        return { outcome: "SKIPPED", ...none };
      }
      await this.storage.removeObject(image.objectKey);
      return { outcome: "COMPRESSED", before: image.sizeBytes, after: copy.length };
    } catch (error) {
      this.logger.warn(
        `Image ${image.id} (${image.objectKey}) non compressée : ${(error as Error).message}`,
      );
      return { outcome: "FAILED", ...none };
    }
  }

  /** Remet le dossier en fin de file ; `compressedAt` le retire de la file une fois soldé. */
  private async touch(folderId: string, now: Date, compressedAt: Date | null): Promise<void> {
    await this.prisma.dayFolder.update({
      where: { id: folderId },
      data: { updatedAt: now, ...(compressedAt ? { compressedAt } : {}) },
      select: { id: true },
    });
  }
}

/** Applique `fn` à chaque élément, `limit` à la fois, dans l'ordre des résultats. */
async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T);
    }
  });
  await Promise.all(workers);
  return results;
}

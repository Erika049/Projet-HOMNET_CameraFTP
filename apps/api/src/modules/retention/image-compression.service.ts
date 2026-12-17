import { Injectable, Logger } from "@nestjs/common";
import type { ImageFormat } from "@prisma/client";
import sharp from "sharp";
import { SYSTEM_ACTOR } from "../audit/audit.service";
import { SYSTEM_META } from "../../common/request-meta";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";

const DAY_MS = 86_400_000;

export interface CompressionRunResult {
  scanned: number;
  compressed: number;
  alreadyOptimal: number;
  errors: number;
  bytesBefore: number;
  bytesAfter: number;
}

interface CompressionTarget {
  id: bigint;
  receivedAt: Date;
  objectKey: string;
  format: ImageFormat;
  sizeBytes: number;
}

/**
 * Compression des images anciennes (CON-03, §10.3).
 *
 * Produit une version compressée de chaque image ancienne et la dépose dans MinIO
 * sous une clé dérivée (`compressedKey`). L'original n'est jamais modifié ni
 * supprimé : la preuve reste intacte tant que la durée contractuelle l'exige.
 * `compressedAt` est posé même quand la compression ne gagne rien, pour ne pas
 * retraiter indéfiniment la même image.
 */
@Injectable()
export class ImageCompressionService {
  private readonly logger = new Logger(ImageCompressionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly minio: MinioService,
    private readonly settings: PlatformSettingsService,
    private readonly audit: AuditService,
  ) {}

  async run(now: Date = new Date()): Promise<CompressionRunResult | null> {
    const enabled = await this.settings.getBoolean("retention.compression_enabled", true);
    if (!enabled) return null;

    const afterDays = await this.settings.getNumber("retention.compression_after_days", 7);
    const batchSize = await this.settings.getNumber("retention.compression_batch_size", 200);
    const quality = await this.settings.getNumber("retention.compression_quality", 70);
    const cutoff = new Date(now.getTime() - afterDays * DAY_MS);

    const targets = await this.prisma.image.findMany({
      where: {
        status: "AVAILABLE",
        compressedAt: null,
        receivedAt: { lt: cutoff },
      },
      orderBy: { receivedAt: "asc" },
      take: batchSize,
      select: {
        id: true,
        receivedAt: true,
        objectKey: true,
        format: true,
        sizeBytes: true,
      },
    });

    const result: CompressionRunResult = {
      scanned: targets.length,
      compressed: 0,
      alreadyOptimal: 0,
      errors: 0,
      bytesBefore: 0,
      bytesAfter: 0,
    };

    for (const target of targets) {
      result.bytesBefore += target.sizeBytes;
      try {
        const outcome = await this.compressOne(target, quality, now);
        if (outcome.compressed) {
          result.compressed += 1;
          result.bytesAfter += outcome.sizeBytes;
        } else {
          result.alreadyOptimal += 1;
          result.bytesAfter += target.sizeBytes;
        }
      } catch (error) {
        result.errors += 1;
        this.logger.warn(
          `Compression impossible pour l'image ${target.id.toString()} (${target.objectKey})`,
          error,
        );
      }
    }

    if (result.scanned > 0) {
      await this.audit.recordSafely({
        action: "retention.compression.run",
        actor: SYSTEM_ACTOR,
        meta: SYSTEM_META,
        metadata: {
          scanned: result.scanned,
          compressed: result.compressed,
          alreadyOptimal: result.alreadyOptimal,
          errors: result.errors,
          bytesBefore: result.bytesBefore,
          bytesAfter: result.bytesAfter,
        },
      });
      this.logger.log(JSON.stringify({ msg: "Image compression run", ...result }));
    }

    return result;
  }

  private async compressOne(
    target: CompressionTarget,
    quality: number,
    now: Date,
  ): Promise<{ compressed: boolean; sizeBytes: number }> {
    const original = await this.minio.getObjectBuffer(target.objectKey);
    const output = await this.renderCompressed(original, target.format, quality);
    const compressedKey = compressedObjectKey(target.objectKey, output.contentType);

    if (output.body.length >= original.length) {
      // Aucun gain : on marque l'image comme traitée sans stocker de dérivé.
      await this.markProcessed(target.id, target.receivedAt, now, null);
      return { compressed: false, sizeBytes: target.sizeBytes };
    }

    await this.minio.putObject(compressedKey, output.body, output.contentType);
    await this.markProcessed(target.id, target.receivedAt, now, compressedKey);
    return { compressed: true, sizeBytes: output.body.length };
  }

  private markProcessed(
    id: bigint,
    receivedAt: Date,
    now: Date,
    compressedKey: string | null,
  ): Promise<unknown> {
    return this.prisma.image.update({
      where: { id_receivedAt: { id, receivedAt } },
      data: { compressedAt: now, compressedKey },
    });
  }

  private renderCompressed(
    buffer: Buffer,
    format: ImageFormat,
    quality: number,
  ): Promise<{ body: Buffer; contentType: string }> {
    const image = sharp(buffer, { failOn: "error" });
    switch (format) {
      case "JPEG":
        return image.jpeg({ quality, mozjpeg: true }).toBuffer().then((body) => ({
          body,
          contentType: "image/jpeg",
        }));
      case "PNG":
        return image.png({ compressionLevel: 9 }).toBuffer().then((body) => ({
          body,
          contentType: "image/png",
        }));
      case "WEBP":
        return image.webp({ quality }).toBuffer().then((body) => ({
          body,
          contentType: "image/webp",
        }));
      case "BMP":
        // Le BMP n'a pas de mode « qualité » : on produit un JPEG compact.
        return image.jpeg({ quality, mozjpeg: true }).toBuffer().then((body) => ({
          body,
          contentType: "image/jpeg",
        }));
      default:
        return Promise.reject(new Error(`Format non compressible : ${format}`));
    }
  }
}

/** Clé dérivée à côté de l'originale : `.../photo.jpg` → `.../photo.c.jpg`. */
export function compressedObjectKey(objectKey: string, contentType: string): string {
  const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
  const base = objectKey.replace(/\.[^.]+$/, "");
  return `${base}.c.${extension}`;
}

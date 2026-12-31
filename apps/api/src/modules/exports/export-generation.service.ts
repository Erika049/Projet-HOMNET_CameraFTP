import { Injectable, Logger } from "@nestjs/common";
import { EXPORT_DOWNLOAD_DAYS } from "@camera-ftp/shared";
import type { ExportOrigin, ExportRequest, Prisma } from "@prisma/client";
import { ZipArchive } from "archiver";
import { once } from "node:events";
import { Transform } from "node:stream";
import { SYSTEM_META } from "../../common/request-meta";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";
import { NotificationsService } from "../notifications/notifications.service";
import type { TemplatePayload } from "../notifications/templates";

const DAY_MS = 86_400_000;
const BATCH = 200;
/** Sans signe de vie depuis ce délai, une génération est considérée interrompue et relancée. */
const STALE_MS = 60 * 60_000;
/** Le client est prévenu des exports qu'il peut télécharger lui-même. */
const CLIENT_FACING: ExportOrigin[] = ["CLIENT_REQUEST", "ADMIN"];

export interface ExportRunResult {
  generated: number;
  failed: number;
  expired: number;
  requeued: number;
}

type ExportRow = ExportRequest & {
  client: { name: string; storagePrefix: string; status: string };
  camera: { name: string } | null;
};

interface ManifestRow {
  file: string;
  camera: string;
  capturedAt: string;
  receivedAt: string;
  format: string;
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  compressed: boolean;
}

const formatDay = (at: Date) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Douala", dateStyle: "long" }).format(at);
const shortDay = (at: Date) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Douala", dateStyle: "short" }).format(at);

export function slug(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "camera"
  );
}

/** Nom d'une image dans l'archive : `<caméra>/<AAAA-MM-JJ>/<horodatage>-<id>.<ext>` (heure de Douala). */
export function entryName(image: {
  id: bigint;
  cameraName: string;
  capturedAt: Date;
  format: string;
}): string {
  const local = new Date(image.capturedAt.getTime() + 3_600_000).toISOString();
  const day = local.slice(0, 10);
  const time = local.slice(11, 19).replaceAll(":", "-");
  return `${slug(image.cameraName)}/${day}/${day}_${time}-${image.id}.${image.format.toLowerCase()}`;
}

/** Manifeste CSV (séparateur « ; », lisible par Excel en français), BOM UTF-8 inclus. */
export function manifestCsv(rows: ManifestRow[]): string {
  const cell = (value: string | number) => {
    const text = String(value);
    return /[;"\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const header = [
    "fichier",
    "camera",
    "capture",
    "reception",
    "format",
    "largeur",
    "hauteur",
    "taille_octets",
    "empreinte_sha256_original",
    "copie_compressee",
  ];
  const lines = rows.map((r) =>
    [
      r.file,
      r.camera,
      r.capturedAt,
      r.receivedAt,
      r.format,
      r.width,
      r.height,
      r.sizeBytes,
      r.sha256,
      r.compressed ? "oui" : "non",
    ]
      .map(cell)
      .join(";"),
  );
  return `\uFEFF${[header.join(";"), ...lines].join("\r\n")}\r\n`;
}

/**
 * Génération des archives d'export (CON-05, cahier des charges §10.6).
 *
 * Une demande validée (APPROVED) passe en PROCESSING, ses images — originaux ou copies
 * compressées (CON-03) — sont réunies dans un ZIP construit en flux vers MinIO
 * (`<espace client>/exports/<demande>.zip`), avec un manifeste CSV (dates, empreinte SHA-256
 * de l'original reçu, copie ou original). La demande passe READY, téléchargeable 7 jours
 * (décision du 2026-12-31), puis EXPIRED : l'archive est supprimée. Sans image sur la période,
 * ou en cas d'erreur, la demande passe FAILED avec son motif. Chaque étape est journalisée ;
 * le client est prévenu quand il peut télécharger lui-même (demande ou export créé par HOMNET
 * pour un client actif).
 */
@Injectable()
export class ExportGenerationService {
  private readonly logger = new Logger(ExportGenerationService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MinioService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * `budgetMs` : pas de nouvelle génération au-delà ; `exportIds` : limite le passage à ces
   * demandes (relance ciblée, tests).
   */
  async run(
    now = new Date(),
    budgetMs = 50_000,
    scope: { exportIds?: string[] } = {},
  ): Promise<ExportRunResult> {
    const result: ExportRunResult = { generated: 0, failed: 0, expired: 0, requeued: 0 };
    if (this.running) return result;
    this.running = true;
    const deadline = Date.now() + budgetMs;
    const inScope: Prisma.ExportRequestWhereInput = scope.exportIds
      ? { id: { in: scope.exportIds } }
      : {};
    try {
      result.expired = await this.expireArchives(now, inScope);
      result.requeued = await this.requeueStale(now, inScope);
      while (Date.now() < deadline) {
        const next = await this.claimNext(inScope);
        if (!next) break;
        if (await this.generate(next)) result.generated += 1;
        else result.failed += 1;
      }
    } finally {
      this.running = false;
    }
    return result;
  }

  private async claimNext(inScope: Prisma.ExportRequestWhereInput): Promise<ExportRow | null> {
    for (;;) {
      const candidate = await this.prisma.exportRequest.findFirst({
        where: { status: "APPROVED", ...inScope },
        orderBy: [{ reviewedAt: "asc" }, { createdAt: "asc" }],
        select: { id: true },
      });
      if (!candidate) return null;
      const claimed = await this.prisma.exportRequest.updateMany({
        where: { id: candidate.id, status: "APPROVED" },
        data: { status: "PROCESSING", failureReason: null },
      });
      if (claimed.count === 1) {
        return this.prisma.exportRequest.findUniqueOrThrow({
          where: { id: candidate.id },
          include: {
            client: { select: { name: true, storagePrefix: true, status: true } },
            camera: { select: { name: true } },
          },
        });
      }
    }
  }

  private async generate(request: ExportRow): Promise<boolean> {
    const where: Prisma.ImageWhereInput = {
      clientId: request.clientId,
      ...(request.cameraId ? { cameraId: request.cameraId } : {}),
      status: "AVAILABLE",
      capturedAt: { gte: request.periodStart, lte: request.periodEnd },
    };
    const total = await this.prisma.image.count({ where });
    if (total === 0) {
      await this.fail(
        request,
        "aucune image n'est conservée sur cette période (images supprimées ou hors conservation).",
      );
      return false;
    }

    const objectKey = `${request.client.storagePrefix}exports/${request.id}.zip`;
    // Images déjà compressées (JPEG) : stockées sans recompression.
    const archive = new ZipArchive({ zlib: { level: 0 } });
    let sizeBytes = 0;
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        sizeBytes += chunk.length;
        callback(null, chunk);
      },
    });
    archive.pipe(counter);
    const upload = this.storage.putObjectStream(objectKey, counter, "application/zip");
    // Une erreur d'envoi interrompt l'archive au lieu de la laisser bloquée.
    const uploadFailure = upload.catch((error: unknown) => {
      archive.abort();
      throw error;
    });
    uploadFailure.catch(() => undefined);

    const rows: ManifestRow[] = [];
    let missing = 0;
    try {
      let cursor: bigint | undefined;
      for (;;) {
        const images = await this.prisma.image.findMany({
          where: { ...where, ...(cursor === undefined ? {} : { id: { gt: cursor } }) },
          orderBy: { id: "asc" },
          take: BATCH,
          select: {
            id: true,
            capturedAt: true,
            receivedAt: true,
            objectKey: true,
            compressedKey: true,
            format: true,
            width: true,
            height: true,
            sizeBytes: true,
            sha256: true,
            camera: { select: { name: true } },
          },
        });
        const last = images[images.length - 1];
        if (!last) break;
        cursor = last.id;
        for (const image of images) {
          const capturedAt = image.capturedAt ?? image.receivedAt;
          const name = entryName({
            id: image.id,
            cameraName: image.camera.name,
            capturedAt,
            format: image.format,
          });
          let stream;
          try {
            stream = await this.storage.getObjectStream(image.objectKey);
          } catch (error) {
            // Fichier manquant : signalé dans le manifeste, l'export continue.
            missing += 1;
            this.logger.warn(
              `Export ${request.id} : image ${image.id} illisible (${(error as Error).message}).`,
            );
            continue;
          }
          const entered = once(archive, "entry");
          archive.append(stream, { name, date: capturedAt });
          await Promise.race([entered, uploadFailure]);
          rows.push({
            file: name,
            camera: image.camera.name,
            capturedAt: capturedAt.toISOString(),
            receivedAt: image.receivedAt.toISOString(),
            format: image.format,
            width: image.width,
            height: image.height,
            sizeBytes: image.sizeBytes,
            sha256: image.sha256,
            compressed: Boolean(image.compressedKey && image.compressedKey === image.objectKey),
          });
        }
        // Signe de vie : une génération longue n'est pas prise pour une génération interrompue.
        await this.prisma.exportRequest.update({
          where: { id: request.id },
          data: { updatedAt: new Date() },
          select: { id: true },
        });
        if (images.length < BATCH) break;
      }
      if (rows.length === 0) throw new Error("aucune image n'a pu être lue dans le stockage.");
      archive.append(manifestCsv(rows), { name: "manifeste.csv" });
      await Promise.all([archive.finalize(), upload]);
    } catch (error) {
      archive.abort();
      await upload.catch(() => undefined);
      await this.storage.removeObject(objectKey);
      const message = (error as Error).message;
      this.logger.error(`Export ${request.id} non généré : ${message}`);
      await this.fail(
        request,
        message.startsWith("aucune")
          ? message
          : "erreur technique pendant la préparation de l'archive.",
      );
      return false;
    }

    const readyAt = new Date();
    const downloadUntil = new Date(readyAt.getTime() + EXPORT_DOWNLOAD_DAYS * DAY_MS);
    const updated = await this.prisma.exportRequest.updateMany({
      where: { id: request.id, status: "PROCESSING" },
      data: {
        status: "READY",
        objectKey,
        sizeBytes: BigInt(sizeBytes),
        readyAt,
        downloadUntil,
        failureReason: null,
      },
    });
    if (updated.count !== 1) {
      await this.storage.removeObject(objectKey);
      return false;
    }
    await this.audit.recordSafely({
      action: "export.generated",
      actor: SYSTEM_ACTOR,
      meta: SYSTEM_META,
      clientId: request.clientId,
      target: { type: "export_request", id: request.id, label: this.exportName(request) },
      metadata: {
        origin: request.origin,
        images: rows.length,
        missing,
        sizeBytes,
        downloadUntil: downloadUntil.toISOString(),
      },
    });
    if (this.clientCanDownload(request)) {
      await this.notifySafely("export.ready", request, {
        exportName: this.exportName(request),
        availableUntil: formatDay(downloadUntil),
      });
    }
    return true;
  }

  private async fail(request: ExportRow, reason: string): Promise<void> {
    const failureReason = reason.charAt(0).toUpperCase() + reason.slice(1);
    await this.prisma.exportRequest.updateMany({
      where: { id: request.id, status: "PROCESSING" },
      data: { status: "FAILED", failureReason: failureReason.slice(0, 255) },
    });
    await this.audit.recordSafely({
      action: "export.failed",
      actor: SYSTEM_ACTOR,
      meta: SYSTEM_META,
      clientId: request.clientId,
      target: { type: "export_request", id: request.id, label: this.exportName(request) },
      reason: failureReason,
      metadata: { origin: request.origin },
    });
    if (this.clientCanDownload(request)) {
      await this.notifySafely("export.failed", request, {
        exportName: this.exportName(request),
        reason,
      });
    }
  }

  /** Archives arrivées au terme des 7 jours : fichier supprimé, demande EXPIRED. */
  private async expireArchives(
    now: Date,
    inScope: Prisma.ExportRequestWhereInput,
  ): Promise<number> {
    const due = await this.prisma.exportRequest.findMany({
      where: { status: "READY", downloadUntil: { lte: now }, ...inScope },
      select: { id: true, clientId: true, objectKey: true, downloadUntil: true },
      take: 100,
    });
    let expired = 0;
    for (const request of due) {
      if (request.objectKey) await this.storage.removeObjectsOrThrow([request.objectKey]);
      const updated = await this.prisma.exportRequest.updateMany({
        where: { id: request.id, status: "READY" },
        data: { status: "EXPIRED", objectKey: null },
      });
      if (updated.count !== 1) continue;
      expired += 1;
      await this.audit.recordSafely({
        action: "export.expired",
        actor: SYSTEM_ACTOR,
        meta: SYSTEM_META,
        clientId: request.clientId,
        target: { type: "export_request", id: request.id },
        metadata: { downloadUntil: request.downloadUntil?.toISOString() ?? null },
      });
    }
    return expired;
  }

  /** Génération interrompue (redémarrage de l'API) : la demande repart en file. */
  private async requeueStale(now: Date, inScope: Prisma.ExportRequestWhereInput): Promise<number> {
    const stale = await this.prisma.exportRequest.updateMany({
      where: {
        status: "PROCESSING",
        updatedAt: { lt: new Date(now.getTime() - STALE_MS) },
        ...inScope,
      },
      data: { status: "APPROVED" },
    });
    return stale.count;
  }

  private clientCanDownload(request: ExportRow): boolean {
    return CLIENT_FACING.includes(request.origin) && request.client.status !== "TERMINATED";
  }

  private exportName(request: ExportRow): string {
    const scope = request.camera?.name ?? "Toutes les caméras";
    return `${scope} · ${shortDay(request.periodStart)} → ${shortDay(request.periodEnd)}`;
  }

  private async notifySafely(
    event: "export.ready" | "export.failed",
    request: ExportRow,
    payload: TemplatePayload,
  ): Promise<void> {
    try {
      await this.notifications.notify({
        event,
        clientId: request.clientId,
        payload,
        dedupeKey: `${event}:${request.id}`,
      });
    } catch (error) {
      this.logger.warn(
        `Notification ${event} non envoyée pour l'export ${request.id} : ${(error as Error).message}`,
      );
    }
  }
}

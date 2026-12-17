import type { PrismaClient } from "@prisma/client";
import {
  EXPORT_DOWNLOAD_WINDOW_DAYS,
} from "@camera-ftp/shared";
import type {
  ExportCompletion,
  ExportJobRepository,
  ExportRequestRecord,
  ExportSourceImage,
  LoadedExportJob,
} from "./export.processor";

const DAY_MS = 86_400_000;

const REQUEST_SELECT = {
  id: true,
  clientId: true,
  cameraId: true,
  periodStart: true,
  periodEnd: true,
  origin: true,
  status: true,
} as const;

/** Accès base du worker pour la file `exports` (CON-05). */
export class PrismaExportRepository implements ExportJobRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async load(exportRequestId: string): Promise<LoadedExportJob | null> {
    const request = await this.prisma.exportRequest.findUnique({
      where: { id: exportRequestId },
      select: {
        ...REQUEST_SELECT,
        client: { select: { name: true } },
      },
    });
    if (!request) return null;

    const { client: _client, ...record } = request;
    const images = await this.prisma.image.findMany({
      where: {
        clientId: record.clientId,
        cameraId: record.cameraId ?? undefined,
        status: "AVAILABLE",
        capturedAt: { gte: record.periodStart, lte: record.periodEnd },
        folder: { deletedAt: null },
      },
      select: {
        id: true,
        capturedAt: true,
        receivedAt: true,
        objectKey: true,
        format: true,
        width: true,
        height: true,
        sizeBytes: true,
        camera: { select: { name: true } },
      },
      orderBy: { capturedAt: "asc" },
    });

    return {
      request: record as ExportRequestRecord,
      images: images.map(
        (image): ExportSourceImage => ({
          id: image.id.toString(),
          capturedAt: image.capturedAt,
          receivedAt: image.receivedAt,
          objectKey: image.objectKey,
          format: image.format,
          width: image.width,
          height: image.height,
          sizeBytes: image.sizeBytes,
          cameraName: image.camera.name,
        }),
      ),
    };
  }

  async markProcessing(exportRequestId: string): Promise<boolean> {
    const updated = await this.prisma.exportRequest.updateMany({
      where: {
        id: exportRequestId,
        status: { in: ["APPROVED", "PROCESSING", "FAILED"] },
      },
      data: { status: "PROCESSING" },
    });
    return updated.count > 0;
  }

  async markReady(exportRequestId: string, completion: ExportCompletion): Promise<void> {
    const now = new Date();
    const updated = await this.prisma.exportRequest.updateMany({
      where: { id: exportRequestId, status: "PROCESSING" },
      data: {
        status: "READY",
        objectKey: completion.storageKey,
        sizeBytes: BigInt(completion.sizeBytes),
        readyAt: now,
        downloadUntil: new Date(now.getTime() + EXPORT_DOWNLOAD_WINDOW_DAYS * DAY_MS),
      },
    });
    if (updated.count === 0) {
      throw new Error(`La demande d'export ${exportRequestId} n'est plus en cours.`);
    }
  }

  async markFailed(exportRequestId: string, code: string, message: string): Promise<void> {
    await this.prisma.exportRequest.updateMany({
      where: {
        id: exportRequestId,
        status: { in: ["APPROVED", "PROCESSING"] },
      },
      data: { status: "FAILED" },
    });
  }

  async expireStale(now: Date): Promise<number> {
    const result = await this.prisma.exportRequest.updateMany({
      where: { status: "READY", downloadUntil: { lte: now } },
      data: { status: "EXPIRED" },
    });
    return result.count;
  }

  /** Journalisation côté worker : mêmes règles que AuditService (append-only). */
  async recordAudit(entry: {
    action: "export.prepared" | "export.failed";
    clientId: string;
    exportRequestId: string;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    const rows = await this.prisma.$queryRaw<{ ref: string }[]>`
      SELECT 'AUD-' || to_char(now() AT TIME ZONE 'Africa/Douala', 'YYYY') || '-' || lpad(nextval('audit_log_reference_seq')::text, 5, '0') AS ref`;
    await this.prisma.auditLog.create({
      data: {
        reference: rows[0]?.ref ?? `AUD-${Date.now()}`,
        actorLabel: "Système",
        action: entry.action,
        category: "DATA",
        entityType: "export_request",
        entityId: entry.exportRequestId,
        clientId: entry.clientId,
        details: entry.metadata as object,
      },
    });
  }
}

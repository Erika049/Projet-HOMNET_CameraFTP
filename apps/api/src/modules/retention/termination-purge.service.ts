import { Injectable, Logger } from "@nestjs/common";
import {
  EXPORT_IN_PROGRESS,
  isUnderProtection,
  PROTECTING_EVIDENCE,
  type ProtectedPeriod,
} from "../../common/retention/data-guards";
import { SYSTEM_META } from "../../common/request-meta";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { readRetentionSettings } from "../../common/settings/retention-settings";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";

const CLIENTS_PER_RUN = 20;
const BATCH = 500;

export type TerminationPurgeOutcome = "PURGED" | "PARTIAL" | "POSTPONED" | "FAILED";

export interface TerminationPurgeResult {
  clients: number;
  purged: number;
  partial: number;
  postponed: number;
  failed: number;
  imagesDeleted: number;
  imagesProtected: number;
}

interface DueClient {
  id: string;
  code: string;
  name: string;
  exportEndsAt: Date | null;
}

/**
 * Suppression des images d'un client résilié à la fin de sa fenêtre d'export (PC-9) :
 * l'accès est fermé 30 jours après la résiliation, les images restent 30 jours de plus pour un
 * export à sa demande, puis sont supprimées (« pas de délai supplémentaire »). C'est la date
 * annoncée au client par la notification `grace.started`.
 *
 * Mêmes contrôles que la suppression à J97 (CON-04) : un export en cours reporte la purge
 * (réglage « Vérifier les exports et preuves avant suppression ») ; les images couvertes par
 * une protection des preuves demandée ou en vigueur sont toujours gardées, et supprimées au
 * passage qui suit la levée. `clients.images_purged_at` marque la purge terminée.
 */
@Injectable()
export class TerminationPurgeService {
  private readonly logger = new Logger(TerminationPurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MinioService,
    private readonly settings: PlatformSettingsService,
    private readonly audit: AuditService,
  ) {}

  /** `clientIds` : limite le passage à ces clients (relance ciblée, tests). */
  async run(
    now = new Date(),
    scope: { clientIds?: string[] } = {},
  ): Promise<TerminationPurgeResult> {
    const { checkPendingRequests } = await readRetentionSettings(this.settings);
    const result: TerminationPurgeResult = {
      clients: 0,
      purged: 0,
      partial: 0,
      postponed: 0,
      failed: 0,
      imagesDeleted: 0,
      imagesProtected: 0,
    };
    const due: DueClient[] = await this.prisma.client.findMany({
      where: {
        status: "TERMINATED",
        exportEndsAt: { lte: now },
        imagesPurgedAt: null,
        ...(scope.clientIds ? { id: { in: scope.clientIds } } : {}),
      },
      orderBy: { exportEndsAt: "asc" },
      take: CLIENTS_PER_RUN,
      select: { id: true, code: true, name: true, exportEndsAt: true },
    });
    result.clients = due.length;
    for (const client of due) {
      try {
        const report = await this.purge(client, now, checkPendingRequests);
        result.imagesDeleted += report.deleted;
        result.imagesProtected += report.kept;
        if (report.outcome === "PURGED") result.purged += 1;
        else if (report.outcome === "PARTIAL") result.partial += 1;
        else result.postponed += 1;
      } catch (error) {
        result.failed += 1;
        this.logger.error(
          `Purge après résiliation du client ${client.id} impossible : ${(error as Error).message}`,
        );
      }
    }
    return result;
  }

  private async purge(
    client: DueClient,
    now: Date,
    checkExports: boolean,
  ): Promise<{ outcome: TerminationPurgeOutcome; deleted: number; kept: number }> {
    if (checkExports) {
      const exports = await this.prisma.exportRequest.count({
        where: { clientId: client.id, status: { in: EXPORT_IN_PROGRESS } },
      });
      if (exports > 0) return { outcome: "POSTPONED", deleted: 0, kept: 0 };
    }
    const protections = await this.prisma.evidenceProtection.findMany({
      where: { clientId: client.id, status: { in: PROTECTING_EVIDENCE } },
      select: { cameraId: true, periodStart: true, periodEnd: true },
    });
    const byCamera = new Map<string, ProtectedPeriod[]>();
    for (const p of protections) {
      byCamera.set(p.cameraId, [...(byCamera.get(p.cameraId) ?? []), p]);
    }

    let deleted = 0;
    let kept = 0;
    let cursor: bigint | undefined;
    const folderIds = new Set<string>();
    for (;;) {
      const images = await this.prisma.image.findMany({
        where: { clientId: client.id, ...(cursor === undefined ? {} : { id: { gt: cursor } }) },
        orderBy: { id: "asc" },
        take: BATCH,
        select: {
          id: true,
          cameraId: true,
          folderId: true,
          receivedAt: true,
          capturedAt: true,
          objectKey: true,
          thumbnailKey: true,
          compressedKey: true,
        },
      });
      const last = images[images.length - 1];
      if (!last) break;
      cursor = last.id;
      const removable = images.filter(
        (image) => !isUnderProtection(image, byCamera.get(image.cameraId) ?? []),
      );
      kept += images.length - removable.length;
      if (removable.length > 0) {
        const keys = new Set<string>();
        for (const image of removable) {
          for (const key of [image.objectKey, image.thumbnailKey, image.compressedKey]) {
            if (key) keys.add(key);
          }
          folderIds.add(image.folderId);
        }
        // Fichiers d'abord : une ligne n'est jamais retirée tant que son fichier existe encore.
        await this.storage.removeObjectsOrThrow([...keys]);
        const removed = await this.prisma.image.deleteMany({
          where: { clientId: client.id, id: { in: removable.map((image) => image.id) } },
        });
        deleted += removed.count;
      }
      if (images.length < BATCH) break;
    }

    await this.settleFolders([...folderIds], now);
    const outcome: TerminationPurgeOutcome = kept === 0 ? "PURGED" : "PARTIAL";
    if (outcome === "PURGED") {
      await this.prisma.client.update({
        where: { id: client.id },
        data: { imagesPurgedAt: now },
      });
    }
    if (deleted > 0 || outcome === "PURGED") {
      await this.audit.recordSafely({
        action: "client.images_purged",
        actor: SYSTEM_ACTOR,
        meta: SYSTEM_META,
        clientId: client.id,
        target: { type: "client", id: client.id, label: `${client.code} · ${client.name}` },
        metadata: {
          outcome,
          exportEndsAt: client.exportEndsAt?.toISOString() ?? null,
          imagesDeleted: deleted,
          imagesProtected: kept,
          exportsChecked: checkExports,
        },
      });
    }
    return { outcome, deleted, kept };
  }

  /** Recalcule les dossiers touchés ; un dossier vidé passe à DELETED (historique conservé). */
  private async settleFolders(folderIds: string[], now: Date): Promise<void> {
    for (const folderId of folderIds) {
      const remaining = await this.prisma.image.aggregate({
        where: { folderId },
        _count: { _all: true },
        _sum: { sizeBytes: true },
      });
      const count = remaining._count._all;
      await this.prisma.dayFolder.update({
        where: { id: folderId },
        data:
          count === 0
            ? { imageCount: 0, totalBytes: 0n, deletedAt: now, retentionStage: "DELETED" }
            : { imageCount: count, totalBytes: BigInt(remaining._sum.sizeBytes ?? 0) },
      });
    }
  }
}

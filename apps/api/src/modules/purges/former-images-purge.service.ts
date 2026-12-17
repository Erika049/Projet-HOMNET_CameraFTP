import { Injectable, Logger } from "@nestjs/common";
import type { EvidenceStatus, ExportStatus } from "@prisma/client";
import { SYSTEM_META } from "../../common/request-meta";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";

/** Images traitées par lot : une requête, une suppression MinIO groupée, une suppression en base. */
const BATCH = 500;
/** Transferts arrivés à échéance traités par passage ; les suivants attendent le passage suivant. */
const TRANSFERS_PER_RUN = 20;
/** Une protection demandée ou en vigueur suspend la suppression de sa période (CON-07, PC-8). */
const PROTECTING: EvidenceStatus[] = ["REQUESTED", "ACTIVE"];
/** Un export non terminé peut encore lire les images : la purge attend (CON-04). */
const EXPORT_IN_PROGRESS: ExportStatus[] = ["REQUESTED", "APPROVED", "PROCESSING"];

export type FormerImagesOutcome =
  | "PURGED" // toutes les images d'avant transfert sont supprimées
  | "PARTIAL" // images supprimées, d'autres gardées sous protection : nouvel essai plus tard
  | "POSTPONED" // export en cours : rien n'est supprimé, nouvel essai plus tard
  | "RETURNED" // la caméra est revenue à l'ancien propriétaire : ses images restent les siennes
  | "FAILED";

export interface FormerImagesPurgeReport {
  transferId: string;
  outcome: FormerImagesOutcome;
  imagesDeleted: number;
  imagesProtected: number;
}

interface DueTransfer {
  id: string;
  cameraId: string;
  fromClientId: string | null;
  transferredAt: Date;
  oldImagesDeleteAt: Date;
  camera: { name: string; clientId: string | null };
}

/**
 * Purge J+30 des images d'avant transfert (CON-08, PC-9). Après le transfert d'une caméra
 * (CAM-07), les images reçues par l'ancien propriétaire lui restent consultables et
 * exportables par HOMNET pendant 30 jours, puis sont supprimées définitivement : fichiers
 * MinIO (original, vignette, version compressée), lignes `images`, dossiers du jour soldés.
 *
 * Suppression contrôlée (CON-04) : jamais pendant un export non terminé de l'ancien
 * propriétaire sur la caméra, jamais pour une image couverte par une protection des preuves
 * demandée ou en vigueur. Le transfert n'est marqué purgé qu'une fois toutes ses images
 * supprimées : les images gardées le seront au passage qui suit la fin de leur protection.
 */
@Injectable()
export class FormerImagesPurgeService {
  private readonly logger = new Logger(FormerImagesPurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MinioService,
    private readonly audit: AuditService,
  ) {}

  async run(now: Date = new Date()): Promise<FormerImagesPurgeReport[]> {
    const due = await this.prisma.cameraOwnershipTransfer.findMany({
      where: { oldImagesDeleteAt: { lte: now }, oldImagesPurgedAt: null },
      orderBy: { oldImagesDeleteAt: "asc" },
      take: TRANSFERS_PER_RUN,
      select: {
        id: true,
        cameraId: true,
        fromClientId: true,
        transferredAt: true,
        oldImagesDeleteAt: true,
        camera: { select: { name: true, clientId: true } },
      },
    });
    const reports: FormerImagesPurgeReport[] = [];
    for (const transfer of due) {
      try {
        reports.push(await this.purge(transfer, now));
      } catch (error) {
        // Un transfert en échec n'empêche pas les autres ; il sera repris au passage suivant.
        this.logger.error(
          `Purge J+30 du transfert ${transfer.id} impossible : ${(error as Error).message}`,
        );
        reports.push({
          transferId: transfer.id,
          outcome: "FAILED",
          imagesDeleted: 0,
          imagesProtected: 0,
        });
      }
    }
    return reports;
  }

  private async purge(transfer: DueTransfer, now: Date): Promise<FormerImagesPurgeReport> {
    const report = (outcome: FormerImagesOutcome, deleted = 0, kept = 0) => ({
      transferId: transfer.id,
      outcome,
      imagesDeleted: deleted,
      imagesProtected: kept,
    });
    const fromClientId = transfer.fromClientId;
    if (!fromClientId) {
      await this.markPurged(transfer.id, now);
      return report("PURGED");
    }
    if (transfer.camera.clientId === fromClientId) {
      // Caméra rendue à l'ancien propriétaire avant J+30 : ses images redeviennent celles du
      // propriétaire actuel et suivent la conservation ordinaire de son offre.
      await this.markPurged(transfer.id, now);
      await this.record(transfer, fromClientId, "RETURNED", 0, 0);
      return report("RETURNED");
    }

    const exportInProgress = await this.prisma.exportRequest.count({
      where: {
        clientId: fromClientId,
        status: { in: EXPORT_IN_PROGRESS },
        OR: [{ cameraId: transfer.cameraId }, { cameraId: null }],
        periodStart: { lt: transfer.transferredAt },
      },
    });
    if (exportInProgress > 0) return report("POSTPONED");

    const protections = await this.prisma.evidenceProtection.findMany({
      where: { clientId: fromClientId, cameraId: transfer.cameraId, status: { in: PROTECTING } },
      select: { periodStart: true, periodEnd: true },
    });
    const isProtected = (at: Date) =>
      protections.some((p) => at >= p.periodStart && at <= p.periodEnd);

    let deleted = 0;
    let kept = 0;
    let cursor: bigint | undefined;
    const folderIds = new Set<string>();
    for (;;) {
      const images = await this.prisma.image.findMany({
        where: {
          clientId: fromClientId,
          cameraId: transfer.cameraId,
          receivedAt: { lt: transfer.transferredAt },
          ...(cursor === undefined ? {} : { id: { gt: cursor } }),
        },
        orderBy: { id: "asc" },
        take: BATCH,
        select: {
          id: true,
          receivedAt: true,
          capturedAt: true,
          folderId: true,
          objectKey: true,
          thumbnailKey: true,
          compressedKey: true,
        },
      });
      if (images.length === 0) break;
      cursor = images[images.length - 1]!.id;
      const removable = images.filter(
        (image) => !isProtected(image.capturedAt ?? image.receivedAt),
      );
      kept += images.length - removable.length;
      if (removable.length === 0) continue;
      // Fichiers d'abord : une ligne n'est jamais retirée tant que son fichier existe encore.
      await this.storage.removeObjectsOrThrow(
        removable.flatMap((image) =>
          [image.objectKey, image.thumbnailKey, image.compressedKey].filter((key): key is string =>
            Boolean(key),
          ),
        ),
      );
      const result = await this.prisma.image.deleteMany({
        where: { clientId: fromClientId, id: { in: removable.map((image) => image.id) } },
      });
      deleted += result.count;
      for (const image of removable) folderIds.add(image.folderId);
    }

    await this.settleFolders([...folderIds], now);
    const outcome: FormerImagesOutcome = kept > 0 ? "PARTIAL" : "PURGED";
    if (outcome === "PURGED") await this.markPurged(transfer.id, now);
    if (deleted > 0 || outcome === "PURGED") {
      await this.record(transfer, fromClientId, outcome, deleted, kept);
    }
    return report(outcome, deleted, kept);
  }

  /** Recalcule les dossiers touchés ; un dossier vidé est marqué supprimé (historique conservé). */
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

  private markPurged(transferId: string, now: Date): Promise<unknown> {
    return this.prisma.cameraOwnershipTransfer.update({
      where: { id: transferId },
      data: { oldImagesPurgedAt: now },
    });
  }

  private record(
    transfer: DueTransfer,
    fromClientId: string,
    outcome: FormerImagesOutcome,
    imagesDeleted: number,
    imagesProtected: number,
  ): Promise<void> {
    return this.audit.recordSafely({
      action: "camera.former_images_purged",
      actor: SYSTEM_ACTOR,
      meta: SYSTEM_META,
      clientId: fromClientId,
      target: { type: "camera", id: transfer.cameraId, label: transfer.camera.name },
      metadata: {
        transferId: transfer.id,
        transferredAt: transfer.transferredAt.toISOString(),
        outcome,
        imagesDeleted,
        imagesProtected,
      },
    });
  }
}

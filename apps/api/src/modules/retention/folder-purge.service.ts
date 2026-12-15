import { Injectable } from "@nestjs/common";
import type { ArchiveFolder, FolderDeletionCheck } from "@camera-ftp/shared";
import { notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { RetentionAdminService } from "./retention.service";

const DAY_MS = 86_400_000;
const BLOCKING_EXPORT_STATUSES = ["REQUESTED", "APPROVED", "PROCESSING", "READY"] as const;

/**
 * Suppression définitive contrôlée d'un dossier (CON-04, §10.7).
 *
 * Avant toute suppression :
 * - aucun export en cours ou disponible couvrant la journée du dossier ;
 * - aucune Protection des preuves active couvrant cette journée ;
 * - si la période de conservation n'est pas échue, un motif de dérogation
 *   explicite est exigé et tracé dans l'audit.
 *
 * La suppression efface les images et leurs objets MinIO (original, miniature,
 * compressée) puis marque le dossier `DELETED`/`deletedAt`. Le dossier reste
 * listé pour l'historique ; il ne peut plus être restauré.
 */
@Injectable()
export class FolderPurgeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly minio: MinioService,
    private readonly retention: RetentionAdminService,
    private readonly audit: AuditService,
  ) {}

  async check(folderId: string, now: Date = new Date()): Promise<FolderDeletionCheck> {
    const folder = await this.findFolder(folderId);
    const blockers = await this.blockers(folder, now);
    return {
      folderId,
      canDelete: blockers.length === 0,
      blockers,
      retentionOver: this.isRetentionOver(folder, now),
      imageCount: Number(folder.imageCount),
      totalBytes: Number(folder.totalBytes),
    };
  }

  async purge(
    actor: AuthUser,
    folderId: string,
    overrideReason: string | undefined,
    meta: RequestMeta,
  ): Promise<ArchiveFolder> {
    const folder = await this.findFolder(folderId);
    const check = await this.check(folderId);
    if (!check.canDelete) {
      throw unprocessable(
        "FOLDER_DELETE_BLOCKED",
        `Suppression impossible : ${check.blockers.join(" ")}`,
        { blockers: check.blockers },
      );
    }
    if (!check.retentionOver) {
      if (!overrideReason) {
        throw unprocessable(
          "FOLDER_RETENTION_RUNNING",
          "La période de conservation n'est pas échue : un motif de dérogation est requis.",
        );
      }
    }

    const images = await this.prisma.image.findMany({
      where: { folderId },
      select: { objectKey: true, thumbnailKey: true, compressedKey: true },
    });

    const keys = images.flatMap((img) =>
      [img.objectKey, img.thumbnailKey, img.compressedKey].filter(
        (k): k is string => typeof k === "string" && k.length > 0,
      ),
    );
    for (const key of keys) {
      await this.minio.removeObject(key);
    }

    await this.prisma.image.deleteMany({ where: { folderId } });
    const updated = await this.prisma.dayFolder.update({
      where: { id: folderId },
      data: { deletedAt: new Date(), retentionStage: "DELETED" },
    });

    await this.audit.record({
      action: "archive.folder.purge",
      actor: actorOf(actor),
      meta,
      target: {
        type: "day_folder",
        id: folderId,
        label: `${folder.client?.name ?? ""} · ${folder.camera?.name ?? ""} · ${folder.day.toISOString().slice(0, 10)}`,
      },
      clientId: folder.clientId,
      reason: overrideReason ?? null,
      metadata: {
        imageCount: images.length,
        objectCount: keys.length,
        totalBytes: Number(folder.totalBytes),
        retentionOver: check.retentionOver,
      },
    });

    return this.retention.getFolder(folderId);
  }

  private async findFolder(folderId: string) {
    const folder = await this.prisma.dayFolder.findUnique({
      where: { id: folderId },
      include: {
        camera: { select: { id: true, name: true } },
        client: { select: { id: true, name: true } },
      },
    });
    if (!folder) throw notFound("FOLDER_NOT_FOUND", "Dossier introuvable.");
    return folder;
  }

  private isRetentionOver(
    folder: { retentionEndsAt: Date; graceEndsAt: Date | null },
    now: Date,
  ): boolean {
    const limit = folder.graceEndsAt ?? folder.retentionEndsAt;
    return limit.getTime() <= now.getTime();
  }

  private async blockers(
    folder: {
      id: string;
      deletedAt: Date | null;
      day: Date;
      cameraId: string;
      clientId: string;
      retentionEndsAt: Date;
      graceEndsAt: Date | null;
    },
    now: Date,
  ): Promise<string[]> {
    const blockers: string[] = [];
    if (folder.deletedAt) {
      blockers.push("Ce dossier a déjà été supprimé.");
      return blockers;
    }

    const dayStart = new Date(folder.day);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS - 1);

    const exports = await this.prisma.exportRequest.findMany({
      where: {
        status: { in: [...BLOCKING_EXPORT_STATUSES] },
        clientId: folder.clientId,
        OR: [{ cameraId: folder.cameraId }, { cameraId: null }],
        periodStart: { lte: dayEnd },
        periodEnd: { gte: dayStart },
      },
      select: { id: true, status: true, downloadUntil: true },
    });
    const activeExports = exports.filter(
      (e) => !e.downloadUntil || e.downloadUntil.getTime() > now.getTime(),
    );
    if (activeExports.length > 0) {
      blockers.push(
        `${activeExports.length} export(s) en cours ou disponible(s) couvrent ce dossier.`,
      );
    }

    const evidence = await this.prisma.evidenceProtection.findFirst({
      where: {
        cameraId: folder.cameraId,
        status: "ACTIVE",
        periodStart: { lte: dayEnd },
        periodEnd: { gte: dayStart },
      },
      select: { id: true },
    });
    if (evidence) {
      blockers.push("Une Protection des preuves active couvre ce dossier.");
    }

    return blockers;
  }
}

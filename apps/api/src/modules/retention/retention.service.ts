import { Injectable } from "@nestjs/common";
import type {
  ArchiveFolder,
  ArchiveFolderPage,
  ArchiveVisibility,
  ArchiveVisibilityAction,
  RetentionStage,
} from "@camera-ftp/shared";
import {
  type DayFolder,
  type FolderVisibility,
  Prisma,
  type RetentionStage as PrismaRetentionStage,
} from "@prisma/client";
import { notFound, unprocessable } from "../../common/errors";
import { SYSTEM_META, type RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";

const DAY_MS = 86_400_000;
const VISIBILITY_TARGET: Record<ArchiveVisibilityAction, FolderVisibility> = {
  HIDE: "HIDDEN",
  SHOW: "VISIBLE",
  ARCHIVE: "ARCHIVED",
  RESTORE: "VISIBLE",
};

interface FolderQuery {
  page: number;
  limit: number;
  clientId?: string;
  cameraId?: string;
  stage?: RetentionStage;
  visibility?: ArchiveVisibility;
  expiringWithinDays?: number;
  from?: string;
  to?: string;
}

type FolderRow = DayFolder & {
  camera: { id: string; name: string } | null;
  client: { id: string; name: string } | null;
};

/**
 * Console d'archivage (ARCH-*) : lecture des dossiers J0 et actions de visibilité.
 * Masquer, archiver et restaurer sont trois actions distinctes ; aucune ne supprime.
 */
@Injectable()
export class RetentionAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listFolders(query: FolderQuery): Promise<ArchiveFolderPage> {
    const { page, limit } = query;
    const now = new Date();
    const where: Prisma.DayFolderWhereInput = {
      deletedAt: null,
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.cameraId ? { cameraId: query.cameraId } : {}),
      ...(query.stage ? { retentionStage: query.stage as PrismaRetentionStage } : {}),
      ...(query.visibility ? { visibility: query.visibility as FolderVisibility } : {}),
      ...(query.from || query.to
        ? {
            day: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
      ...(query.expiringWithinDays !== undefined
        ? {
            retentionEndsAt: {
              lte: new Date(now.getTime() + query.expiringWithinDays * DAY_MS),
            },
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.dayFolder.count({ where }),
      this.prisma.dayFolder.findMany({
        where,
        include: {
          camera: { select: { id: true, name: true } },
          client: { select: { id: true, name: true } },
        },
        orderBy: [{ retentionEndsAt: "asc" }, { day: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const protectedCameraIds = [...new Set(rows.map((f) => f.cameraId))];
    const protections = protectedCameraIds.length
      ? await this.prisma.evidenceProtection.findMany({
          where: {
            cameraId: { in: protectedCameraIds },
            status: "ACTIVE",
            OR: [{ protectedUntil: null }, { protectedUntil: { gt: new Date() } }],
          },
          select: { cameraId: true, periodStart: true, periodEnd: true },
        })
      : [];

    const items = rows.map((f) => this.toFolder(f, protections));
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) || 0 };
  }

  /** Relit un dossier seul (après une action) avec son indicateur de protection. */
  async getFolder(folderId: string): Promise<ArchiveFolder> {
    const folder = await this.prisma.dayFolder.findUnique({
      where: { id: folderId },
      include: {
        camera: { select: { id: true, name: true } },
        client: { select: { id: true, name: true } },
      },
    });
    if (!folder) throw notFound("FOLDER_NOT_FOUND", "Dossier introuvable.");
    const protections = await this.prisma.evidenceProtection.findMany({
      where: { cameraId: folder.cameraId, status: "ACTIVE" },
      select: { cameraId: true, periodStart: true, periodEnd: true },
    });
    return this.toFolder(folder, protections);
  }

  async setVisibility(
    actor: AuthUser,
    folderId: string,
    action: ArchiveVisibilityAction,
    meta: RequestMeta = SYSTEM_META,
  ): Promise<ArchiveFolder> {
    const folder = await this.prisma.dayFolder.findUnique({
      where: { id: folderId },
      include: { camera: { select: { id: true, name: true } }, client: { select: { id: true, name: true } } },
    });
    if (!folder || folder.deletedAt) {
      throw notFound("FOLDER_NOT_FOUND", "Dossier introuvable.");
    }
    if (
      folder.visibility === "ARCHIVED" &&
      action !== "RESTORE" &&
      action !== "SHOW"
    ) {
      throw unprocessable(
        "FOLDER_ARCHIVED",
        "Le dossier est archivé : restauration requise avant cette action.",
      );
    }

    const updated = await this.prisma.dayFolder.update({
      where: { id: folderId },
      data: { visibility: VISIBILITY_TARGET[action] },
    });
    await this.audit.record({
      action: `archive.folder.${action.toLowerCase()}`,
      actor: actorOf(actor),
      meta,
      target: {
        type: "day_folder",
        id: folderId,
        label: `${folder.client?.name ?? ""} · ${folder.camera?.name ?? ""} · ${folder.day.toISOString().slice(0, 10)}`,
      },
      clientId: folder.clientId,
      metadata: { from: folder.visibility, to: updated.visibility },
    });

    const protections = await this.prisma.evidenceProtection.findMany({
      where: {
        cameraId: folder.cameraId,
        status: "ACTIVE",
        OR: [{ protectedUntil: null }, { protectedUntil: { gt: new Date() } }],
      },
      select: { cameraId: true, periodStart: true, periodEnd: true },
    });
    return this.toFolder({ ...updated, camera: folder.camera, client: folder.client }, protections);
  }

  private toFolder(
    f: FolderRow,
    protections: { cameraId: string; periodStart: Date; periodEnd: Date }[],
  ): ArchiveFolder {
    const day = f.day.getTime();
    const evidenceProtected = protections.some(
      (p) =>
        p.cameraId === f.cameraId &&
        day >= new Date(p.periodStart).setHours(0, 0, 0, 0) &&
        day <= new Date(p.periodEnd).setHours(23, 59, 59, 999),
    );
    return {
      id: f.id,
      clientId: f.clientId,
      clientName: f.client?.name ?? null,
      cameraId: f.cameraId,
      cameraName: f.camera?.name ?? null,
      day: f.day.toISOString().slice(0, 10),
      imageCount: f.imageCount,
      totalBytes: Number(f.totalBytes),
      visibility: f.visibility as ArchiveVisibility,
      retentionStage: f.retentionStage as RetentionStage,
      currentUntil: f.currentUntil.toISOString(),
      extendedUntil: f.extendedUntil?.toISOString() ?? null,
      retentionEndsAt: f.retentionEndsAt.toISOString(),
      graceEndsAt: f.graceEndsAt?.toISOString() ?? null,
      evidenceProtected,
    };
  }
}

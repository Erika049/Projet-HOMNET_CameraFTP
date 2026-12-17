import { Injectable, Logger } from "@nestjs/common";
import type { RetentionStage } from "@camera-ftp/shared";
import { Prisma } from "@prisma/client";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { SYSTEM_META } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";

const DAY_MS = 86_400_000;
/** Borne absolue de conservation (PC-1) : J97 quelle que soit l'offre. */
const MAX_RETENTION_DAYS = 97;
const RUN_BATCH = 500;

const EXPORT_BLOCKING_STATUSES = ["REQUESTED", "APPROVED", "PROCESSING", "READY"] as const;

export interface RetentionRunSummary {
  scanned: number;
  horizonsSynced: number;
  transitioned: number;
  deleted: number;
  deleteBlocked: number;
}

type FolderWithHorizon = Prisma.DayFolderGetPayload<object>;

/**
 * Moteur de conservation (CON-01, §10.2, PC-1, PC-7).
 *
 * Chaque passe recalcule le stade de chaque dossier à partir de ses bornes
 * datées (J0 = jour de réception) : CURRENT → EXTENDED → END_OF_RETENTION →
 * GRACE → DELETED. La suppression n'est que logique (`deletedAt`) : la purge
 * physique et les contrôles fins relèvent de CON-04.
 *
 * Avant toute suppression, les exports en cours et les protections de preuves
 * actives suspendent la transition (le dossier reste en GRACE).
 *
 * Note : l'architecture prévoit ce traitement dans `apps/worker` (file BullMQ
 * `retention`). En attendant que la file existe, le moteur tourne dans l'API
 * via `RetentionScheduler`, comme `TerminationScheduler` ; il est idempotent
 * et sans état, son déplacement vers le worker ne changera pas la logique.
 */
@Injectable()
export class RetentionEngineService {
  private readonly logger = new Logger(RetentionEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: PlatformSettingsService,
  ) {}

  async runOnce(now: Date = new Date()): Promise<RetentionRunSummary> {
    const summary: RetentionRunSummary = {
      scanned: 0,
      horizonsSynced: 0,
      transitioned: 0,
      deleted: 0,
      deleteBlocked: 0,
    };

    const graceDays = await this.settings.getNumber("retention.grace_period_days", 30);
    const autoArchive = await this.settings.getString("retention.auto_archive", "end_of_retention");
    const checkPending = await this.settings.getBoolean("retention.check_pending_requests", true);

    let cursor: string | undefined;
    for (;;) {
      const folders = await this.prisma.dayFolder.findMany({
        where: { deletedAt: null },
        orderBy: { id: "asc" },
        take: RUN_BATCH,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      if (folders.length === 0) break;
      cursor = folders[folders.length - 1]!.id;
      summary.scanned += folders.length;

      for (const folder of folders) {
        const synced = await this.syncHorizons(folder, graceDays, now);
        if (synced) summary.horizonsSynced += 1;
        const outcome = await this.applyStage(folder, now, {
          graceDays,
          autoArchive,
          checkPending,
        });
        if (outcome === "transitioned") summary.transitioned += 1;
        if (outcome === "deleted") {
          summary.deleted += 1;
          summary.transitioned += 1;
        }
        if (outcome === "blocked") summary.deleteBlocked += 1;
      }

      if (folders.length < RUN_BATCH) break;
    }

    if (summary.scanned > 0) {
      this.logger.log(JSON.stringify({ msg: "Retention run completed", ...summary }));
    }
    return summary;
  }

  /**
   * Complète les bornes datées manquantes à partir de l'offre active du client.
   * `retentionEndsAt` est obligatoire en base ; on ne le recalcule que s'il
   * précède `currentUntil` (donnée incohérente). Retourne true si une borne a
   * été corrigée.
   */
  private async syncHorizons(
    folder: FolderWithHorizon,
    graceDays: number,
    now: Date,
  ): Promise<boolean> {
    const data: Prisma.DayFolderUpdateInput = {};
    const j0 = folder.day.getTime();

    if (!folder.extendedUntil) {
      const plan = await this.activePlan(folder.clientId);
      if (plan && plan.extendedRetentionDays > 0) {
        data.extendedUntil = new Date(
          j0 + (plan.retentionDays + plan.extendedRetentionDays) * DAY_MS,
        );
      }
    }
    if (!folder.graceEndsAt) {
      data.graceEndsAt = new Date(folder.retentionEndsAt.getTime() + graceDays * DAY_MS);
    }
    if (folder.retentionEndsAt.getTime() <= folder.currentUntil.getTime()) {
      data.retentionEndsAt = new Date(j0 + MAX_RETENTION_DAYS * DAY_MS);
    }

    if (Object.keys(data).length === 0) return false;
    await this.prisma.dayFolder.update({ where: { id: folder.id }, data });
    Object.assign(folder, data);
    return true;
  }

  private async activePlan(clientId: string) {
    const subscription = await this.prisma.subscription.findFirst({
      where: { clientId, status: { in: ["ACTIVE", "GRACE_PERIOD"] } },
      orderBy: { startsAt: "desc" },
      include: { plan: true },
    });
    return subscription?.plan ?? null;
  }

  /** Calcule le stade cible du dossier à la date `now`. */
  stageAt(folder: FolderWithHorizon, now: Date): RetentionStage {
    if (folder.deletedAt) return "DELETED";
    const t = now.getTime();
    if (t <= folder.currentUntil.getTime()) return "CURRENT";
    if (folder.extendedUntil && t <= folder.extendedUntil.getTime()) return "EXTENDED";
    if (t <= folder.retentionEndsAt.getTime()) return "END_OF_RETENTION";
    if (folder.graceEndsAt && t <= folder.graceEndsAt.getTime()) return "GRACE";
    return "DELETED";
  }

  private async applyStage(
    folder: FolderWithHorizon,
    now: Date,
    options: { graceDays: number; autoArchive: string; checkPending: boolean },
  ): Promise<"none" | "transitioned" | "deleted" | "blocked"> {
    const target = this.stageAt(folder, now);
    const current = folder.retentionStage as RetentionStage;

    if (target === current) return "none";

    // La suppression effective est suspendue par les exports en cours et les
    // protections de preuves actives : le dossier reste en GRACE.
    if (target === "DELETED" && options.checkPending) {
      const blocked = await this.isDeletionSuspended(folder, now);
      if (blocked) {
        if (current !== "GRACE") {
          await this.prisma.dayFolder.update({
            where: { id: folder.id },
            data: { retentionStage: "GRACE" },
          });
          folder.retentionStage = "GRACE";
        }
        await this.audit.record({
          action: "retention.delete_blocked",
          actor: SYSTEM_ACTOR,
          meta: SYSTEM_META,
          target: { type: "day_folder", id: folder.id },
          clientId: folder.clientId,
          metadata: { reason: blocked, retentionEndsAt: folder.retentionEndsAt },
        });
        return "blocked";
      }
    }

    const data: Prisma.DayFolderUpdateInput = { retentionStage: target };
    if (target === "DELETED") {
      data.deletedAt = now;
    } else if (
      target === "END_OF_RETENTION" &&
      options.autoArchive === "end_of_retention" &&
      folder.visibility === "VISIBLE"
    ) {
      data.visibility = "ARCHIVED";
    }

    await this.prisma.dayFolder.update({ where: { id: folder.id }, data });
    await this.audit.record({
      action:
        target === "DELETED"
          ? "retention.folder.deleted"
          : `retention.stage.${target.toLowerCase()}`,
      actor: SYSTEM_ACTOR,
      meta: SYSTEM_META,
      target: { type: "day_folder", id: folder.id },
      clientId: folder.clientId,
      metadata: {
        from: current,
        to: target,
        day: folder.day.toISOString().slice(0, 10),
        ...(data.visibility ? { autoArchived: true } : {}),
      },
    });
    return target === "DELETED" ? "deleted" : "transitioned";
  }

  /**
   * Vrai si une export en cours ou une protection de preuves active couvre le
   * jour du dossier. Renvoie le motif de suspension, ou null.
   */
  private async isDeletionSuspended(folder: FolderWithHorizon, now: Date): Promise<string | null> {
    const dayStart = new Date(folder.day);
    dayStart.setUTCHours(0, 0, 0, 0);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS - 1);

    const [exportBlock, evidenceBlock] = await Promise.all([
      this.prisma.exportRequest.findFirst({
        where: {
          clientId: folder.clientId,
          OR: [{ cameraId: folder.cameraId }, { cameraId: null }],
          status: { in: [...EXPORT_BLOCKING_STATUSES] },
          periodStart: { lte: dayEnd },
          periodEnd: { gte: dayStart },
        },
        select: { id: true, status: true, downloadUntil: true },
      }),
      this.prisma.evidenceProtection.findFirst({
        where: {
          cameraId: folder.cameraId,
          status: "ACTIVE",
          periodStart: { lte: dayEnd },
          periodEnd: { gte: dayStart },
          OR: [{ protectedUntil: null }, { protectedUntil: { gt: now } }],
        },
        select: { id: true },
      }),
    ]);

    // Un export READY n'est bloquant que si le téléchargement est encore ouvert.
    if (
      exportBlock &&
      (exportBlock.status !== "READY" ||
        (exportBlock.downloadUntil !== null && exportBlock.downloadUntil > now))
    ) {
      return `export ${exportBlock.id} (${exportBlock.status})`;
    }
    if (evidenceBlock) return `evidence_protection ${evidenceBlock.id}`;
    return null;
  }
}

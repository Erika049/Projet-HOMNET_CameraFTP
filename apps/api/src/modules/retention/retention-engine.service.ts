import { Injectable, Logger } from "@nestjs/common";
import { PORTAL_RETENTION_STANDARD_DAYS, type RetentionAutoArchiveMode } from "@camera-ftp/shared";
import type { Prisma, RetentionStage } from "@prisma/client";
import { SYSTEM_META } from "../../common/request-meta";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { readRetentionSettings } from "../../common/settings/retention-settings";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";

const DAY_MS = 86_400_000;
/** Africa/Douala = UTC+1, sans heure d'été : les bornes tombent à minuit, heure de Douala. */
const DOUALA_OFFSET_MS = 3_600_000;
const PAGE = 500;

/** Étapes que le moteur fait encore évoluer ; GRACE et DELETED sont terminales pour lui. */
const OPEN_STAGES: RetentionStage[] = ["CURRENT", "EXTENDED", "END_OF_RETENTION"];
const STAGE_ORDER: RetentionStage[] = [
  "CURRENT",
  "EXTENDED",
  "END_OF_RETENTION",
  "GRACE",
  "DELETED",
];

/**
 * Étape à partir de laquelle un dossier est archivé automatiquement (Paramètres → Conservation) :
 * sortie de l'accès client, entrée dans le délai de grâce, ou jamais.
 */
export function autoArchiveFrom(mode: RetentionAutoArchiveMode): RetentionStage | null {
  if (mode === "end_of_retention") return "END_OF_RETENTION";
  if (mode === "grace_end") return "GRACE";
  return null;
}

/** Vrai si un dossier qui avance de `from` à `to` atteint l'étape d'archivage automatique. */
export function reachesArchiveStage(
  from: RetentionStage,
  to: RetentionStage,
  archiveFrom: RetentionStage | null,
): boolean {
  if (!archiveFrom) return false;
  const rank = (stage: RetentionStage) => STAGE_ORDER.indexOf(stage);
  return rank(to) > rank(from) && rank(to) >= rank(archiveFrom);
}

export interface RetentionPlan {
  retentionDays: number;
  extendedRetentionDays: number;
}

/** Sans abonnement : conservation standard seule (§10.1), comme le portail client. */
export const STANDARD_RETENTION: RetentionPlan = {
  retentionDays: PORTAL_RETENTION_STANDARD_DAYS,
  extendedRetentionDays: 0,
};

export interface FolderSchedule {
  /** Fin de l'accès courant : fin de J7. */
  currentUntil: Date;
  /** Fin de la conservation étendue (option Premium) : fin de J37, sinon null. */
  extendedUntil: Date | null;
  /** Début du délai de grâce : 30 jours avant la fin de conservation (J97), PC-1. */
  graceStartsAt: Date;
}

/** Fin du jour J`dayNumber` d'un dossier du jour J0 (`day`, colonne DATE) : minuit à Douala. */
export function endOfDayNumber(day: Date, dayNumber: number): Date {
  return new Date(day.getTime() - DOUALA_OFFSET_MS + (dayNumber + 1) * DAY_MS);
}

/**
 * Échéances d'un dossier du jour J0 selon l'offre du client (cahier des charges §10.2, PC-1).
 * `day` est la date du dossier (colonne DATE, jour de réception à Douala) ; la fin de
 * conservation `retentionEndsAt` (J97) est fixée à la création du dossier et ne dépend pas de
 * l'offre. Le délai de grâce est inclus dans les 97 jours : il en occupe les 30 derniers.
 */
export function folderSchedule(
  day: Date,
  plan: RetentionPlan,
  retentionEndsAt: Date,
  graceDays: number,
): FolderSchedule {
  const endOf = (dayNumber: number) => endOfDayNumber(day, dayNumber);
  const currentUntil = endOf(plan.retentionDays);
  const extendedUntil =
    plan.extendedRetentionDays > 0 ? endOf(plan.retentionDays + plan.extendedRetentionDays) : null;
  const accessEnd = (extendedUntil ?? currentUntil).getTime();
  const graceStartsAt = new Date(
    Math.max(accessEnd, retentionEndsAt.getTime() - graceDays * DAY_MS),
  );
  return { currentUntil, extendedUntil, graceStartsAt };
}

/**
 * Étape d'un dossier à l'instant `now` :
 * - CURRENT (J0–J7) : accès courant du client ;
 * - EXTENDED (J8–J37, option Premium) : le client y a encore accès ;
 * - END_OF_RETENTION (jusqu'à J67) : retiré de l'espace client, accessible à HOMNET seul ;
 * - GRACE (J68–J97) : délai de grâce, exportable par HOMNET (PC-7) avant la suppression.
 */
export function stageAt(schedule: FolderSchedule, now: Date): Exclude<RetentionStage, "DELETED"> {
  const t = now.getTime();
  if (t < schedule.currentUntil.getTime()) return "CURRENT";
  if (schedule.extendedUntil && t < schedule.extendedUntil.getTime()) return "EXTENDED";
  if (t < schedule.graceStartsAt.getTime()) return "END_OF_RETENTION";
  return "GRACE";
}

export interface RetentionRunResult {
  /** Dossiers examinés. */
  examined: number;
  /** Dossiers ayant changé d'étape. */
  advanced: number;
  /** Dossiers entrés dans le délai de grâce. */
  graced: number;
  /** Dossiers archivés automatiquement (visibilité « Archivé »). */
  archived: number;
  /** Clients dont le traitement a échoué (repris au passage suivant). */
  failedClients: number;
}

interface FolderRow {
  id: string;
  day: Date;
  retentionStage: RetentionStage;
  currentUntil: Date;
  extendedUntil: Date | null;
  retentionEndsAt: Date;
}

interface Transition {
  from: RetentionStage;
  to: RetentionStage;
  folders: number;
  archived: number;
  firstDay: string;
  lastDay: string;
}

/**
 * Moteur de conservation automatique (CON-01, PH-35). J0 = date de réception.
 *
 * Pour chaque dossier non terminé, il recalcule les échéances d'accès selon l'offre actuelle du
 * client (une montée en gamme rouvre la conservation étendue, une baisse la referme, §13.3,
 * comme le fait déjà le portail) puis fait évoluer l'étape. L'entrée dans le délai de grâce fixe
 * `graceEndsAt` = fin de conservation ; le dossier n'en ressort plus. La suppression
 * définitive à l'issue de la grâce relève de RetentionDeletionService (CON-04 / CON-07).
 *
 * Paramètres → Conservation : durée du délai de grâce (30 jours par défaut, PC-7) et
 * archivage automatique (un dossier visible passe « Archivé » en atteignant l'étape choisie ;
 * un dossier masqué par HOMNET le reste).
 *
 * Idempotent : chaque mise à jour est conditionnée à l'étape relue, deux passages concurrents
 * ne journalisent pas deux fois. L'échec d'un client n'interrompt pas les autres.
 */
@Injectable()
export class RetentionEngineService {
  private readonly logger = new Logger(RetentionEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: PlatformSettingsService,
  ) {}

  /** `clientIds` : limite le passage à ces clients (relance ciblée, tests). */
  async run(now = new Date(), scope: { clientIds?: string[] } = {}): Promise<RetentionRunResult> {
    const result: RetentionRunResult = {
      examined: 0,
      advanced: 0,
      graced: 0,
      archived: 0,
      failedClients: 0,
    };
    const { gracePeriodDays, autoArchive } = await readRetentionSettings(this.settings);
    const options = { graceDays: gracePeriodDays, archiveFrom: autoArchiveFrom(autoArchive) };
    const clients = await this.prisma.dayFolder.findMany({
      where: {
        deletedAt: null,
        retentionStage: { in: OPEN_STAGES },
        ...(scope.clientIds ? { clientId: { in: scope.clientIds } } : {}),
      },
      select: { clientId: true },
      distinct: ["clientId"],
    });
    for (const { clientId } of clients) {
      try {
        const partial = await this.advanceClient(clientId, now, options);
        result.examined += partial.examined;
        result.advanced += partial.advanced;
        result.graced += partial.graced;
        result.archived += partial.archived;
      } catch (error) {
        result.failedClients += 1;
        this.logger.error(
          `Conservation du client ${clientId} non appliquée : ${(error as Error).message}`,
        );
      }
    }
    return result;
  }

  /**
   * Offre de référence du client : celle de son dernier abonnement, la même règle que le
   * portail pour sa fenêtre de consultation (sinon conservation standard).
   */
  async planOf(clientId: string): Promise<{ plan: RetentionPlan; name: string | null }> {
    const subscription = await this.prisma.subscription.findFirst({
      where: { clientId },
      orderBy: { startsAt: "desc" },
      select: {
        plan: { select: { name: true, retentionDays: true, extendedRetentionDays: true } },
      },
    });
    if (!subscription) return { plan: STANDARD_RETENTION, name: null };
    const { name, retentionDays, extendedRetentionDays } = subscription.plan;
    return {
      plan: {
        retentionDays: Math.max(0, retentionDays),
        extendedRetentionDays: Math.max(0, extendedRetentionDays),
      },
      name,
    };
  }

  private async advanceClient(
    clientId: string,
    now: Date,
    { graceDays, archiveFrom }: { graceDays: number; archiveFrom: RetentionStage | null },
  ): Promise<Omit<RetentionRunResult, "failedClients">> {
    const { plan, name: planName } = await this.planOf(clientId);
    const totals = { examined: 0, advanced: 0, graced: 0, archived: 0 };
    let cursor: string | undefined;

    for (;;) {
      const folders: FolderRow[] = await this.prisma.dayFolder.findMany({
        where: {
          clientId,
          deletedAt: null,
          retentionStage: { in: OPEN_STAGES },
          ...(cursor ? { id: { gt: cursor } } : {}),
        },
        select: {
          id: true,
          day: true,
          retentionStage: true,
          currentUntil: true,
          extendedUntil: true,
          retentionEndsAt: true,
        },
        orderBy: { id: "asc" },
        take: PAGE,
      });
      if (folders.length === 0) break;
      cursor = folders[folders.length - 1]?.id;
      totals.examined += folders.length;

      const changes = folders
        .map((folder) => {
          const schedule = folderSchedule(folder.day, plan, folder.retentionEndsAt, graceDays);
          return { folder, schedule, stage: stageAt(schedule, now) };
        })
        .filter(
          ({ folder, schedule, stage }) =>
            stage !== folder.retentionStage ||
            schedule.currentUntil.getTime() !== folder.currentUntil.getTime() ||
            (schedule.extendedUntil?.getTime() ?? null) !==
              (folder.extendedUntil?.getTime() ?? null),
        );
      if (changes.length > 0) {
        const applied = await this.prisma.$transaction(async (db) => {
          const transitions = new Map<string, Transition>();
          let graced = 0;
          let archived = 0;
          for (const { folder, schedule, stage } of changes) {
            const data: Prisma.DayFolderUpdateManyMutationInput = {
              currentUntil: schedule.currentUntil,
              extendedUntil: schedule.extendedUntil,
              retentionStage: stage,
              ...(stage === "GRACE" ? { graceEndsAt: folder.retentionEndsAt } : {}),
            };
            const updated = await db.dayFolder.updateMany({
              where: { id: folder.id, retentionStage: folder.retentionStage, deletedAt: null },
              data,
            });
            if (updated.count !== 1 || stage === folder.retentionStage) continue;
            if (stage === "GRACE") graced += 1;
            let archivedNow = 0;
            if (reachesArchiveStage(folder.retentionStage, stage, archiveFrom)) {
              const archive = await db.dayFolder.updateMany({
                where: { id: folder.id, visibility: "VISIBLE" },
                data: { visibility: "ARCHIVED" },
              });
              archivedNow = archive.count;
              archived += archivedNow;
            }
            const key = `${folder.retentionStage}>${stage}`;
            const day = folder.day.toISOString().slice(0, 10);
            const entry = transitions.get(key);
            if (entry) {
              entry.folders += 1;
              entry.archived += archivedNow;
              if (day < entry.firstDay) entry.firstDay = day;
              if (day > entry.lastDay) entry.lastDay = day;
            } else {
              transitions.set(key, {
                from: folder.retentionStage,
                to: stage,
                folders: 1,
                archived: archivedNow,
                firstDay: day,
                lastDay: day,
              });
            }
          }
          for (const t of transitions.values()) {
            await this.audit.record(
              {
                action: "retention.stage_changed",
                actor: SYSTEM_ACTOR,
                meta: SYSTEM_META,
                target: { type: "client", id: clientId },
                clientId,
                metadata: { ...t, plan: planName ?? "Standard (sans abonnement)" },
              },
              db,
            );
          }
          const advanced = [...transitions.values()].reduce((sum, t) => sum + t.folders, 0);
          return { advanced, graced, archived };
        });
        totals.advanced += applied.advanced;
        totals.graced += applied.graced;
        totals.archived += applied.archived;
      }
      if (folders.length < PAGE) break;
    }
    return totals;
  }
}

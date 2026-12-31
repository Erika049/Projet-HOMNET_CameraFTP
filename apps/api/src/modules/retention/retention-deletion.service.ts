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
import { endOfDayNumber, RetentionEngineService } from "./retention-engine.service";

const DAY_MS = 86_400_000;
const DOUALA_OFFSET_MS = 3_600_000;
/** Dossiers échus traités par passage ; les suivants attendent le passage suivant. */
const FOLDERS_PER_RUN = 100;
/** Images supprimées par lot : une requête, une suppression MinIO groupée, une en base. */
const BATCH = 500;

export type FolderDeletionOutcome =
  | "DELETED" // toutes les images supprimées, dossier soldé
  | "PARTIAL" // images supprimées, d'autres gardées sous protection des preuves
  | "PROTECTED" // toutes les images restantes sont protégées : rien n'est supprimé
  | "POSTPONED" // export en cours sur la période : nouvel essai au passage suivant
  | "EXTENDED_BY_PLAN" // l'offre actuelle du client conserve encore le dossier
  | "FAILED";

export interface DeletionRunResult {
  due: number;
  deleted: number;
  partial: number;
  protected: number;
  postponed: number;
  extendedByPlan: number;
  failed: number;
  imagesDeleted: number;
  imagesKept: number;
}

interface DueFolder {
  id: string;
  clientId: string;
  cameraId: string;
  day: Date;
  graceEndsAt: Date | null;
  camera: { name: string };
}

/**
 * Suppression définitive contrôlée à l'issue du délai de grâce (CON-04 / PH-54, CON-07 / PH-38,
 * cahier des charges §10.7, PC-7).
 *
 * Un dossier en GRACE dont `grace_ends_at` (J97) est passé est supprimé — fichiers MinIO
 * (image, vignette, copie compressée) puis lignes `images` — après trois contrôles :
 * - abonnement : si l'offre actuelle du client conserve le jour au-delà de J97 (offre
 *   Entreprise à durée négociée), le dossier attend la fin de cette durée ;
 * - exports en cours sur la période (Paramètres → « Vérifier les exports et preuves avant
 *   suppression », activé par défaut) : le dossier est reporté au passage suivant ;
 * - protections des preuves demandées ou en vigueur : toujours respectées, quel que soit le
 *   réglage ; les images couvertes restent, le dossier est soldé après la levée.
 *
 * Jamais déclenchée par la visibilité : seule l'étape et l'échéance comptent. Le dossier soldé
 * reste en base (étape DELETED, `deleted_at`), sa suppression est journalisée
 * (`retention.folder_deleted`). Fichiers d'abord : une ligne n'est jamais retirée tant que
 * son fichier existe encore ; une reprise après interruption ne fait pas de doublon.
 */
@Injectable()
export class RetentionDeletionService {
  private readonly logger = new Logger(RetentionDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MinioService,
    private readonly settings: PlatformSettingsService,
    private readonly audit: AuditService,
    private readonly engine: RetentionEngineService,
  ) {}

  /** `clientIds` : limite le passage à ces clients (relance ciblée, tests). */
  async run(now = new Date(), scope: { clientIds?: string[] } = {}): Promise<DeletionRunResult> {
    const { checkPendingRequests } = await readRetentionSettings(this.settings);
    const result: DeletionRunResult = {
      due: 0,
      deleted: 0,
      partial: 0,
      protected: 0,
      postponed: 0,
      extendedByPlan: 0,
      failed: 0,
      imagesDeleted: 0,
      imagesKept: 0,
    };
    // Les moins récemment examinés d'abord : un dossier protégé ou reporté repasse en fin de file.
    const due: DueFolder[] = await this.prisma.dayFolder.findMany({
      where: {
        retentionStage: "GRACE",
        deletedAt: null,
        graceEndsAt: { lte: now },
        ...(scope.clientIds ? { clientId: { in: scope.clientIds } } : {}),
      },
      orderBy: { updatedAt: "asc" },
      take: FOLDERS_PER_RUN,
      select: {
        id: true,
        clientId: true,
        cameraId: true,
        day: true,
        graceEndsAt: true,
        camera: { select: { name: true } },
      },
    });
    result.due = due.length;
    for (const folder of due) {
      try {
        const { outcome, deleted, kept } = await this.deleteFolder(
          folder,
          now,
          checkPendingRequests,
        );
        result.imagesDeleted += deleted;
        result.imagesKept += kept;
        if (outcome === "DELETED") result.deleted += 1;
        else if (outcome === "PARTIAL") result.partial += 1;
        else if (outcome === "PROTECTED") result.protected += 1;
        else if (outcome === "POSTPONED") result.postponed += 1;
        else if (outcome === "EXTENDED_BY_PLAN") result.extendedByPlan += 1;
      } catch (error) {
        result.failed += 1;
        this.logger.error(
          `Suppression du dossier ${folder.id} impossible : ${(error as Error).message}`,
        );
      }
    }
    return result;
  }

  private async deleteFolder(
    folder: DueFolder,
    now: Date,
    checkExports: boolean,
  ): Promise<{ outcome: FolderDeletionOutcome; deleted: number; kept: number }> {
    const { plan } = await this.engine.planOf(folder.clientId);
    const planEnd = endOfDayNumber(folder.day, plan.retentionDays + plan.extendedRetentionDays);
    if (planEnd > now) {
      await this.touch(folder.id, now);
      return { outcome: "EXTENDED_BY_PLAN", deleted: 0, kept: 0 };
    }

    const dayStart = new Date(folder.day.getTime() - DOUALA_OFFSET_MS);
    const dayEnd = new Date(dayStart.getTime() + DAY_MS);
    const overlapsDay = { periodStart: { lt: dayEnd }, periodEnd: { gte: dayStart } };
    if (checkExports) {
      const exports = await this.prisma.exportRequest.count({
        where: {
          clientId: folder.clientId,
          status: { in: EXPORT_IN_PROGRESS },
          OR: [{ cameraId: folder.cameraId }, { cameraId: null }],
          ...overlapsDay,
        },
      });
      if (exports > 0) {
        await this.touch(folder.id, now);
        return { outcome: "POSTPONED", deleted: 0, kept: 0 };
      }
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

    let deleted = 0;
    let kept = 0;
    let cursor: bigint | undefined;
    for (;;) {
      const images = await this.prisma.image.findMany({
        where: { folderId: folder.id, ...(cursor === undefined ? {} : { id: { gt: cursor } }) },
        orderBy: { id: "asc" },
        take: BATCH,
        select: {
          id: true,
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
      const removable = images.filter((image) => !isUnderProtection(image, protections));
      kept += images.length - removable.length;
      if (removable.length > 0) {
        const keys = new Set<string>();
        for (const image of removable) {
          for (const key of [image.objectKey, image.thumbnailKey, image.compressedKey]) {
            if (key) keys.add(key);
          }
        }
        await this.storage.removeObjectsOrThrow([...keys]);
        const removed = await this.prisma.image.deleteMany({
          where: { folderId: folder.id, id: { in: removable.map((image) => image.id) } },
        });
        deleted += removed.count;
      }
      if (images.length < BATCH) break;
    }

    const outcome: FolderDeletionOutcome =
      kept === 0 ? "DELETED" : deleted > 0 ? "PARTIAL" : "PROTECTED";
    await this.settle(folder.id, now, outcome === "DELETED");
    if (outcome !== "PROTECTED") {
      await this.audit.recordSafely({
        action: "retention.folder_deleted",
        actor: SYSTEM_ACTOR,
        meta: SYSTEM_META,
        clientId: folder.clientId,
        target: {
          type: "day_folder",
          id: folder.id,
          label: `${folder.camera.name} · ${folder.day.toISOString().slice(0, 10)}`,
        },
        metadata: {
          outcome,
          day: folder.day.toISOString().slice(0, 10),
          graceEndsAt: folder.graceEndsAt?.toISOString() ?? null,
          imagesDeleted: deleted,
          imagesProtected: kept,
          exportsChecked: checkExports,
        },
      });
    }
    return { outcome, deleted, kept };
  }

  /** Recalcule le dossier ; soldé, il passe à l'étape DELETED (historique conservé). */
  private async settle(folderId: string, now: Date, done: boolean): Promise<void> {
    if (done) {
      await this.prisma.dayFolder.update({
        where: { id: folderId },
        data: { imageCount: 0, totalBytes: 0n, retentionStage: "DELETED", deletedAt: now },
      });
      return;
    }
    const remaining = await this.prisma.image.aggregate({
      where: { folderId },
      _count: { _all: true },
      _sum: { sizeBytes: true },
    });
    await this.prisma.dayFolder.update({
      where: { id: folderId },
      data: {
        imageCount: remaining._count._all,
        totalBytes: BigInt(remaining._sum.sizeBytes ?? 0),
        updatedAt: now,
      },
    });
  }

  private async touch(folderId: string, now: Date): Promise<void> {
    await this.prisma.dayFolder.update({
      where: { id: folderId },
      data: { updatedAt: now },
      select: { id: true },
    });
  }
}

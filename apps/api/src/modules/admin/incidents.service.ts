import { Injectable } from "@nestjs/common";
import { Prisma, type ReceptionOutcome } from "@prisma/client";
import {
  INCIDENT_CATEGORIES,
  type IncidentCategory,
  type IncidentItem,
  type IncidentPage,
  type InterruptionPeriod,
  type SortOrder,
} from "@camera-ftp/shared";
import { PrismaService } from "../../database/prisma.service";

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_MS: Record<InterruptionPeriod, number> = {
  "24h": DAY_MS,
  "7d": 7 * DAY_MS,
  "30d": 30 * DAY_MS,
  "90d": 90 * DAY_MS,
};

export const RECEPTION_OUTCOME_LABELS: Record<Exclude<ReceptionOutcome, "ACCEPTED">, string> = {
  REJECTED_FORMAT: "Format refusé",
  REJECTED_SIZE: "Taille hors limite",
  REJECTED_INVALID: "Image illisible",
  REJECTED_SENDER: "Émetteur non reconnu",
  REJECTED_PLAN_LIMIT: "Hors offre",
  DUPLICATE: "Doublon",
  INCOMPLETE: "Transfert incomplet",
};

interface Window {
  since: Date;
  now: Date;
  /** Nombre de lignes à lire par source pour pouvoir paginer la fusion. */
  take: number;
  /** Sens chronologique (PH-14) : plus récents (desc, défaut) ou plus anciens d'abord. */
  order: SortOrder;
}

interface ArchiveRow {
  id: string;
  kind: "RETENTION_OVERDUE" | "IMAGES_IN_DELETED_FOLDER";
  occurred_at: Date;
  day: Date;
  client_name: string;
  camera_name: string;
  image_count: number;
}

/**
 * Journal des incidents (ADM-04, §11.5) : fichiers refusés à la réception, générations de vidéo
 * en échec, exports non aboutis, anomalies d'archivage et notifications non envoyées, avec les
 * informations utiles au diagnostic. Les sources sont lues séparément puis fusionnées par date.
 *
 * Anomalies d'archivage détectées :
 * - dossier dont la fin de conservation est passée, non supprimé et non couvert par une
 *   protection des preuves (suppression automatique non effectuée) ;
 * - images encore disponibles dans un dossier marqué supprimé (incohérence base / stockage).
 */
@Injectable()
export class IncidentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: {
    category?: IncidentCategory;
    period: InterruptionPeriod;
    page: number;
    limit: number;
    order?: SortOrder;
  }): Promise<IncidentPage> {
    const order = query.order ?? "desc";
    const now = new Date();
    const window: Window = {
      since: new Date(now.getTime() - PERIOD_MS[query.period]),
      now,
      take: query.page * query.limit,
      order,
    };
    const categories = query.category ? [query.category] : [...INCIDENT_CATEGORIES];
    const [lists, countValues] = await Promise.all([
      Promise.all(categories.map((c) => this.items(c, window))),
      Promise.all(INCIDENT_CATEGORIES.map((c) => this.count(c, window))),
    ]);
    const counts = Object.fromEntries(
      INCIDENT_CATEGORIES.map((c, i) => [c, countValues[i] ?? 0]),
    ) as Record<IncidentCategory, number>;

    const offset = (query.page - 1) * query.limit;
    const items = lists
      .flat()
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) * (order === "asc" ? 1 : -1))
      .slice(offset, offset + query.limit);
    const total = categories.reduce((sum, c) => sum + counts[c], 0);
    return { items, total, page: query.page, limit: query.limit, counts };
  }

  private items(category: IncidentCategory, w: Window): Promise<IncidentItem[]> {
    switch (category) {
      case "RECEPTION":
        return this.reception(w);
      case "VIDEO":
        return this.videos(w);
      case "EXPORT":
        return this.exports(w);
      case "ARCHIVE":
        return this.archive(w);
      case "NOTIFICATION":
        return this.notifications(w);
    }
  }

  private async count(category: IncidentCategory, w: Window): Promise<number> {
    const range = { gte: w.since, lte: w.now };
    switch (category) {
      case "RECEPTION":
        return this.prisma.receptionLog.count({
          where: { receivedAt: range, outcome: { not: "ACCEPTED" } },
        });
      case "VIDEO":
        return this.prisma.timelapseVideo.count({ where: { status: "FAILED", updatedAt: range } });
      case "EXPORT":
        return this.prisma.exportRequest.count({ where: { status: "FAILED", updatedAt: range } });
      case "ARCHIVE": {
        const rows = await this.prisma.$queryRaw<{ n: bigint }[]>`
          SELECT count(*)::bigint AS n FROM (${this.archiveSql(w)}) a`;
        return Number(rows[0]?.n ?? 0);
      }
      case "NOTIFICATION":
        return this.prisma.notification.count({ where: { status: "FAILED", createdAt: range } });
    }
  }

  private async reception(w: Window): Promise<IncidentItem[]> {
    const rows = await this.prisma.receptionLog.findMany({
      where: { receivedAt: { gte: w.since, lte: w.now }, outcome: { not: "ACCEPTED" } },
      select: {
        id: true,
        receivedAt: true,
        filename: true,
        transferUsername: true,
        sizeBytes: true,
        protocol: true,
        outcome: true,
        reason: true,
        quarantineKey: true,
        camera: { select: { name: true, client: { select: { name: true } } } },
      },
      orderBy: { receivedAt: w.order },
      take: w.take,
    });
    return rows.map((r) => ({
      id: `RECEPTION-${r.id}`,
      category: "RECEPTION" as const,
      occurredAt: r.receivedAt.toISOString(),
      title: r.filename,
      detail: [
        RECEPTION_OUTCOME_LABELS[r.outcome as Exclude<ReceptionOutcome, "ACCEPTED">] ?? r.outcome,
        r.reason,
        `compte ${r.transferUsername}`,
        r.protocol,
        r.sizeBytes !== null ? `${r.sizeBytes} octets` : null,
        r.quarantineKey ? `quarantaine : ${r.quarantineKey}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
      clientName: r.camera?.client?.name ?? null,
      cameraName: r.camera?.name ?? null,
    }));
  }

  private async videos(w: Window): Promise<IncidentItem[]> {
    const rows = await this.prisma.timelapseVideo.findMany({
      where: { status: "FAILED", updatedAt: { gte: w.since, lte: w.now } },
      select: {
        id: true,
        name: true,
        updatedAt: true,
        errorCode: true,
        errorMessage: true,
        client: { select: { name: true } },
        camera: { select: { name: true } },
      },
      orderBy: { updatedAt: w.order },
      take: w.take,
    });
    return rows.map((v) => ({
      id: `VIDEO-${v.id}`,
      category: "VIDEO" as const,
      occurredAt: v.updatedAt.toISOString(),
      title: v.name,
      detail: [v.errorCode, v.errorMessage].filter(Boolean).join(" · ") || "Erreur non détaillée",
      clientName: v.client.name,
      cameraName: v.camera.name,
    }));
  }

  private async exports(w: Window): Promise<IncidentItem[]> {
    const rows = await this.prisma.exportRequest.findMany({
      where: { status: "FAILED", updatedAt: { gte: w.since, lte: w.now } },
      select: {
        id: true,
        updatedAt: true,
        periodStart: true,
        periodEnd: true,
        client: { select: { name: true } },
        camera: { select: { name: true } },
      },
      orderBy: { updatedAt: w.order },
      take: w.take,
    });
    return rows.map((e) => ({
      id: `EXPORT-${e.id}`,
      category: "EXPORT" as const,
      occurredAt: e.updatedAt.toISOString(),
      title: `Export ${e.periodStart.toISOString().slice(0, 10)} → ${e.periodEnd.toISOString().slice(0, 10)}`,
      detail: `Demande ${e.id} en échec : l'archive n'a pas pu être produite.`,
      clientName: e.client.name,
      cameraName: e.camera?.name ?? "Toutes les caméras",
    }));
  }

  private archiveSql(w: Window): Prisma.Sql {
    return Prisma.sql`
      SELECT f.id::text AS id, 'RETENTION_OVERDUE' AS kind, f.retention_ends_at AS occurred_at,
             f.day, c.name AS client_name, cam.name AS camera_name, f.image_count AS image_count
        FROM day_folders f
        JOIN clients c ON c.id = f.client_id
        JOIN cameras cam ON cam.id = f.camera_id
       WHERE f.deleted_at IS NULL
         AND f.retention_ends_at BETWEEN ${w.since} AND ${w.now}
         AND NOT EXISTS (
           SELECT 1 FROM evidence_protections p
            WHERE p.camera_id = f.camera_id
              AND p.status IN ('REQUESTED', 'ACTIVE')
              AND p.period_start < f.day + interval '1 day'
              AND p.period_end >= f.day)
      UNION ALL
      SELECT f.id::text, 'IMAGES_IN_DELETED_FOLDER', f.deleted_at, f.day, c.name, cam.name,
             count(i.id)::int
        FROM day_folders f
        JOIN clients c ON c.id = f.client_id
        JOIN cameras cam ON cam.id = f.camera_id
        JOIN images i ON i.folder_id = f.id AND i.status = 'AVAILABLE'
       WHERE f.deleted_at BETWEEN ${w.since} AND ${w.now}
       GROUP BY f.id, f.deleted_at, f.day, c.name, cam.name`;
  }

  private async archive(w: Window): Promise<IncidentItem[]> {
    const rows = await this.prisma.$queryRaw<ArchiveRow[]>`
      SELECT * FROM (${this.archiveSql(w)}) a ORDER BY occurred_at ${Prisma.raw(w.order === "asc" ? "ASC" : "DESC")} LIMIT ${w.take}`;
    return rows.map((r) => {
      const day = r.day.toISOString().slice(0, 10);
      return {
        id: `ARCHIVE-${r.kind}-${r.id}`,
        category: "ARCHIVE" as const,
        occurredAt: r.occurred_at.toISOString(),
        title: `Dossier du ${day}`,
        detail:
          r.kind === "RETENTION_OVERDUE"
            ? `Fin de conservation dépassée, dossier non supprimé (${r.image_count} image(s), aucune protection des preuves).`
            : `${r.image_count} image(s) encore disponible(s) dans un dossier marqué supprimé.`,
        clientName: r.client_name,
        cameraName: r.camera_name,
      };
    });
  }

  private async notifications(w: Window): Promise<IncidentItem[]> {
    const rows = await this.prisma.notification.findMany({
      where: { status: "FAILED", createdAt: { gte: w.since, lte: w.now } },
      select: {
        id: true,
        createdAt: true,
        event: true,
        channel: true,
        subject: true,
        error: true,
        client: { select: { name: true } },
      },
      orderBy: { createdAt: w.order },
      take: w.take,
    });
    return rows.map((n) => ({
      id: `NOTIFICATION-${n.id}`,
      category: "NOTIFICATION" as const,
      occurredAt: n.createdAt.toISOString(),
      title: n.subject,
      detail: [n.channel, n.event, n.error ?? "Erreur non détaillée"].join(" · "),
      clientName: n.client?.name ?? null,
      cameraName: null,
    }));
  }
}

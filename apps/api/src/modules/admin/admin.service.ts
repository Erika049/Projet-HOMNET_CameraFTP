import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import type {
  CameraInterruption,
  CameraInterruptionPage,
  DashboardResponse,
  DemandeItem,
  DemandeKind,
  DemandePage,
  DemandeQuery,
  EvidenceStatus,
  ExportStatus,
  InterruptionPeriod,
  SettingItem,
  SupervisionCamera,
  SupervisionResponse,
} from "@camera-ftp/shared";
import {
  cameraOfflineDelaySeconds,
  RECEPTION_SETTINGS,
  SETTING_VALUE_SCHEMAS,
} from "@camera-ftp/shared";
import { Prisma } from "@prisma/client";
import { AppException, notFound, unprocessable } from "../../common/errors";
import {
  type CameraActivitySettings,
  readCameraActivitySettings,
} from "../../common/settings/camera-activity-settings";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { RequestMeta } from "../../common/request-meta";
import { SYSTEM_META } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { CameraTransferAccountsService } from "../cameras/camera-transfer-accounts.service";
import { NotificationsService } from "../notifications/notifications.service";
import { EXPORT_JOB_QUEUE, type ExportJobQueue } from "../exports/export-job.queue";

const DAY_MS = 86_400_000;
const DOUALA_OFFSET_MS = 60 * 60 * 1000; // Africa/Douala = UTC+1, sans heure d'été

function doualaDay(d: Date): string {
  return new Date(d.getTime() + DOUALA_OFFSET_MS).toISOString().slice(0, 10);
}

const INTERRUPTION_PERIOD_MS: Record<InterruptionPeriod, number> = {
  "24h": DAY_MS,
  "7d": 7 * DAY_MS,
  "30d": 30 * DAY_MS,
  "90d": 90 * DAY_MS,
};

/** Fin d'une interruption selon l'état suivant inscrit dans l'historique. */
const INTERRUPTION_END_REASONS: Partial<Record<string, string>> = {
  ACTIVE: "Reprise des images",
  SUSPENDED: "Caméra suspendue",
  DETACHED: "Caméra désassociée",
  PENDING: "Caméra remise en attente",
};

type InterruptionRow = {
  id: string;
  camera_id: string;
  camera_name: string;
  client_name: string | null;
  started_at: Date;
  ended_at: Date | null;
  next_status: string | null;
  ongoing: boolean;
  total: bigint;
};

function fmtSince(d: Date): string {
  return d.toLocaleString("fr-FR", {
    timeZone: "Africa/Douala",
    dateStyle: "short",
    timeStyle: "short",
  });
}

/**
 * Console d'administration (MAD-*) : tableau de bord, supervision, demandes
 * (exports + protections des preuves) et paramètres globaux.
 */
@Injectable()
export class AdminConsoleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly settings: PlatformSettingsService,
    private readonly transferAccounts: CameraTransferAccountsService,
    @Inject(EXPORT_JOB_QUEUE) private readonly exportJobs: ExportJobQueue,
  ) {}

  private readonly logger = new Logger(AdminConsoleService.name);

  // -------------------------------------------------------------------------
  // Tableau de bord
  // -------------------------------------------------------------------------

  async dashboard(): Promise<DashboardResponse> {
    const now = Date.now();
    const since24h = new Date(now - DAY_MS);
    const activity = await readCameraActivitySettings(this.settings);
    const retentionHorizon = new Date(now + 7 * DAY_MS);
    const subscriptionHorizon = new Date(now + 15 * DAY_MS);

    const [
      clientsTotal,
      clientsActive,
      cameras,
      images24h,
      imagesAgg,
      storageAgg,
      pendingExports,
      evidenceToValidate,
      foldersEnding,
      expiringSubs,
      failedVideos24h,
      plans,
      offlineRows,
    ] = await Promise.all([
      this.prisma.client.count(),
      this.prisma.client.count({ where: { status: "ACTIVE" } }),
      this.prisma.camera.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.image.count({ where: { receivedAt: { gte: since24h } } }),
      this.prisma.image.groupBy({
        by: ["receivedAt"],
        where: { receivedAt: { gte: new Date(now - 7 * DAY_MS) } },
        _count: { _all: true },
      }),
      this.prisma.image.aggregate({ _sum: { sizeBytes: true } }),
      this.prisma.exportRequest.count({ where: { status: "REQUESTED" } }),
      this.prisma.evidenceProtection.count({ where: { status: "REQUESTED" } }),
      this.prisma.dayFolder.count({
        where: {
          deletedAt: null,
          retentionStage: { in: ["END_OF_RETENTION", "GRACE"] },
          retentionEndsAt: { lte: retentionHorizon },
        },
      }),
      this.prisma.subscription.count({
        where: {
          status: "ACTIVE",
          endsAt: { not: null, lte: subscriptionHorizon },
        },
      }),
      this.prisma.timelapseVideo.count({
        where: { status: "FAILED", updatedAt: { gte: since24h } },
      }),
      this.prisma.plan.findMany({
        orderBy: { name: "asc" },
        include: {
          _count: {
            select: {
              subscriptions: { where: { status: { in: ["ACTIVE", "GRACE_PERIOD"] } } },
            },
          },
        },
      }),
      this.prisma.camera.findMany({
        // État tenu à jour par la détection d'inactivité (CAM-06).
        where: { status: "OFFLINE" },
        select: {
          id: true,
          name: true,
          lastImageAt: true,
          captureIntervalSeconds: true,
          client: { select: { name: true } },
        },
        orderBy: { lastImageAt: "asc" },
        take: 8,
      }),
    ]);

    const perStatus = Object.fromEntries(cameras.map((c) => [c.status, c._count._all]));
    const cameraTotal = cameras.reduce((n, c) => n + c._count._all, 0);
    const cameraClientCount = await this.prisma.camera.groupBy({
      by: ["clientId"],
      where: { clientId: { not: null } },
    });

    // Regroupement des images par jour calendaire de Douala sur 7 jours.
    const byDay = new Map<string, number>();
    for (const row of imagesAgg) {
      const key = doualaDay(row.receivedAt);
      byDay.set(key, (byDay.get(key) ?? 0) + row._count._all);
    }
    const imagesPerDay: { date: string; count: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now - i * DAY_MS);
      const key = doualaDay(d);
      imagesPerDay.push({ date: key, count: byDay.get(key) ?? 0 });
    }

    return {
      clients: { active: clientsActive, total: clientsTotal },
      cameras: {
        total: cameraTotal,
        active: perStatus.ACTIVE ?? 0,
        pending: perStatus.PENDING ?? 0,
        offline: perStatus.OFFLINE ?? 0,
        clientCount: cameraClientCount.length,
      },
      images24h,
      storageBytes: Number(storageAgg._sum.sizeBytes ?? 0),
      imagesPerDay,
      toProcess: {
        pendingExports,
        evidenceToValidate,
        foldersEndingRetention: foldersEnding,
        expiringSubscriptions: expiringSubs,
        failedVideoJobs24h: failedVideos24h,
      },
      offers: plans.map((p) => ({
        planCode: p.code,
        planName: p.name,
        clients: p._count.subscriptions,
      })),
      offlineCameras: offlineRows.map((c) => this.toSupervisionCamera(c, activity)),
    };
  }

  // -------------------------------------------------------------------------
  // Supervision
  // -------------------------------------------------------------------------

  async supervision(): Promise<SupervisionResponse> {
    const now = Date.now();
    const since5min = new Date(now - 5 * 60 * 1000);
    const since24h = new Date(now - DAY_MS);
    const activity = await readCameraActivitySettings(this.settings);

    const [
      images5min,
      rejected24h,
      rejectedByReason,
      videos,
      storageAgg,
      offlineRows,
      failedVideos,
    ] = await Promise.all([
      this.prisma.image.count({ where: { receivedAt: { gte: since5min } } }),
      this.prisma.receptionLog.count({
        where: { receivedAt: { gte: since24h }, outcome: { not: "ACCEPTED" } },
      }),
      this.prisma.receptionLog.groupBy({
        by: ["reason"],
        where: { receivedAt: { gte: since24h }, outcome: { not: "ACCEPTED" } },
        _count: { _all: true },
        orderBy: { _count: { reason: "desc" } },
        take: 5,
      }),
      this.prisma.timelapseVideo.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
      this.prisma.image.aggregate({ _sum: { sizeBytes: true } }),
      this.prisma.camera.findMany({
        // État tenu à jour par la détection d'inactivité (CAM-06).
        where: { status: "OFFLINE" },
        select: {
          id: true,
          name: true,
          lastImageAt: true,
          captureIntervalSeconds: true,
          client: { select: { name: true } },
        },
        orderBy: { lastImageAt: "asc" },
        take: 8,
      }),
      this.prisma.timelapseVideo.count({
        where: { status: "FAILED", updatedAt: { gte: since24h } },
      }),
    ]);

    const imagesReceived24h = await this.prisma.image.count({
      where: { receivedAt: { gte: since24h } },
    });
    const videoCounts = Object.fromEntries(videos.map((v) => [v.status, v._count._all]));
    const usedBytes = Number(storageAgg._sum.sizeBytes ?? 0);
    const quotaBytes = await this.prisma.setting.findUnique({
      where: { key: "storage.quota_bytes" },
    });
    const quota = quotaBytes?.value != null ? Number(quotaBytes.value) : null;

    const offlineCameras = offlineRows.map((c) => this.toSupervisionCamera(c, activity));
    const services = [
      {
        name: "Réception FTP / FTPS / SFTP",
        detail: "Le module d'ingestion traite les déposes des caméras.",
        status: (images5min > 0 ? "OK" : "DEGRADED") as "OK" | "DEGRADED" | "DOWN",
      },
      {
        name: "Traitement des images",
        detail:
          images5min > 0
            ? `${Math.round((images5min / 300) * 10) / 10} images/s observées`
            : "Aucune image reçue ces 5 dernières minutes.",
        status: (images5min > 0 ? "OK" : "DEGRADED") as "OK" | "DEGRADED" | "DOWN",
      },
      {
        name: "Génération des vidéos",
        detail:
          (videoCounts.PROCESSING ?? 0) + (videoCounts.PENDING ?? 0) > 0
            ? `File : ${(videoCounts.PENDING ?? 0) + (videoCounts.PROCESSING ?? 0)} · ${failedVideos} échec(s) en 24 h`
            : `${failedVideos} échec(s) en 24 h`,
        status: failedVideos > 0 ? ("DEGRADED" as const) : ("OK" as const),
      },
      {
        name: "Base de données",
        detail: "PostgreSQL opérationnel.",
        status: "OK" as const,
      },
      {
        name: "Stockage",
        detail:
          quota && quota > 0
            ? `${this.gb(usedBytes)} utilisés sur ${this.gb(quota)} (${Math.round((usedBytes / quota) * 100)} %)`
            : `${this.gb(usedBytes)} utilisés`,
        status: quota && usedBytes / quota > 0.9 ? ("DEGRADED" as const) : ("OK" as const),
      },
    ];

    return {
      generatedAt: new Date().toISOString(),
      imagesPerSecond: {
        value: Math.round((images5min / 300) * 10) / 10,
        averageSeconds: 5 * 60,
      },
      rejected24h: {
        count: rejected24h,
        ratio:
          imagesReceived24h + rejected24h > 0 ? rejected24h / (imagesReceived24h + rejected24h) : 0,
      },
      rejectedByReason: rejectedByReason.map((r) => ({
        reason: r.reason ?? "Autre",
        count: r._count._all,
      })),
      videoQueue: {
        pending: videoCounts.PENDING ?? 0,
        processing: videoCounts.PROCESSING ?? 0,
        failed24h: failedVideos,
      },
      storage: {
        usedBytes,
        quotaBytes: quota,
        percent: quota && quota > 0 ? Math.round((usedBytes / quota) * 100) : null,
      },
      services,
      incidents: offlineCameras.map((c) => ({
        type: "Hors ligne",
        label: c.name,
        clientName: c.clientName,
        since: c.offlineSince,
      })),
      offlineCameras,
    };
  }

  /**
   * Historique des interruptions (CAM-08, §11.4) : chaque passage à « hors ligne » inscrit dans
   * l'historique des états, terminé par l'état suivant de la même caméra (reprise des images,
   * suspension…). Une caméra hors ligne sans entrée d'historique (passée hors ligne avant
   * l'enregistrement des interruptions) figure aussi, depuis sa dernière image.
   */
  async interruptions(query: {
    cameraId?: string;
    period: InterruptionPeriod;
    page: number;
    limit: number;
  }): Promise<CameraInterruptionPage> {
    const since = new Date(Date.now() - INTERRUPTION_PERIOD_MS[query.period]);
    const offset = (query.page - 1) * query.limit;
    const camera = query.cameraId
      ? Prisma.sql`AND i.camera_id = ${query.cameraId}::uuid`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<InterruptionRow[]>`
      WITH transitions AS (
        SELECT h.id, h.camera_id, h.to_status, h.changed_at,
               LEAD(h.changed_at) OVER w AS ended_at,
               LEAD(h.to_status) OVER w AS next_status
        FROM camera_status_history h
        WINDOW w AS (PARTITION BY h.camera_id ORDER BY h.changed_at, h.id)
      ),
      interruptions AS (
        SELECT t.id::text AS id, t.camera_id, t.changed_at AS started_at, t.ended_at,
               t.next_status::text AS next_status
        FROM transitions t
        WHERE t.to_status = 'OFFLINE'
        UNION ALL
        SELECT 'camera:' || c.id::text, c.id, COALESCE(c.last_image_at, c.created_at), NULL, NULL
        FROM cameras c
        WHERE c.status = 'OFFLINE'
          AND NOT EXISTS (
            SELECT 1 FROM transitions t
            WHERE t.camera_id = c.id AND t.to_status = 'OFFLINE' AND t.ended_at IS NULL
          )
      )
      SELECT i.id, i.camera_id::text AS camera_id, c.name AS camera_name,
             cl.name AS client_name, i.started_at, i.ended_at, i.next_status,
             (i.ended_at IS NULL AND c.status = 'OFFLINE') AS ongoing,
             COUNT(*) OVER () AS total
      FROM interruptions i
      JOIN cameras c ON c.id = i.camera_id
      LEFT JOIN clients cl ON cl.id = c.client_id
      WHERE (i.ended_at IS NULL OR i.ended_at >= ${since}) ${camera}
      ORDER BY i.started_at DESC, i.id DESC
      LIMIT ${query.limit} OFFSET ${offset}
    `;

    const items: CameraInterruption[] = rows.map((r) => ({
      id: r.id,
      cameraId: r.camera_id,
      cameraName: r.camera_name,
      clientName: r.client_name,
      startedAt: r.started_at.toISOString(),
      endedAt: r.ended_at?.toISOString() ?? null,
      ongoing: r.ongoing,
      endReason: r.next_status ? (INTERRUPTION_END_REASONS[r.next_status] ?? null) : null,
    }));
    // Page au-delà de la dernière : le total vient de la première page.
    const total =
      rows.length > 0
        ? Number(rows[0]!.total)
        : offset > 0
          ? (await this.interruptions({ ...query, page: 1, limit: 1 })).total
          : 0;
    return { items, total, page: query.page, limit: query.limit };
  }

  // -------------------------------------------------------------------------
  // Demandes (exports + protections des preuves)
  // -------------------------------------------------------------------------

  async requests(query: DemandeQuery): Promise<DemandePage> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 15;
    const kinds: DemandeKind[] = query.kind ? [query.kind] : ["EXPORT", "EVIDENCE"];
    // `status` accepte une liste séparée par des virgules (ex. « REQUESTED,APPROVED »).
    const statuses =
      query.status
        ?.split(",")
        .map((s) => s.trim())
        .filter(Boolean) ?? [];
    // Les ongets de la page Demandes regroupent des statuts différents selon le type de demande.
    const tabStatuses: Record<
      NonNullable<DemandeQuery["tab"]>,
      { export: ExportStatus[]; evidence: EvidenceStatus[] }
    > = {
      pending: { export: ["REQUESTED"], evidence: ["REQUESTED"] },
      ongoing: { export: ["APPROVED", "PROCESSING", "READY"], evidence: ["ACTIVE"] },
      history: {
        export: ["REJECTED", "EXPIRED", "FAILED"],
        evidence: ["REJECTED", "EXPIRED", "LIFTED"],
      },
    };
    const tabbed = query.tab ? tabStatuses[query.tab] : null;
    const exportWhere = tabbed
      ? { status: { in: tabbed.export } }
      : statuses.length
        ? { status: { in: statuses as ExportStatus[] } }
        : {};
    const evidenceWhere = tabbed
      ? { status: { in: tabbed.evidence } }
      : statuses.length
        ? { status: { in: statuses as EvidenceStatus[] } }
        : {};

    const countPair = (exportStatuses: ExportStatus[], evidenceStatuses: EvidenceStatus[]) =>
      Promise.all([
        this.prisma.exportRequest.count({ where: { status: { in: exportStatuses } } }),
        this.prisma.evidenceProtection.count({ where: { status: { in: evidenceStatuses } } }),
      ]).then(([e, v]) => e + v);

    const [exports, evidences, pending, ongoing, history] = await Promise.all([
      kinds.includes("EXPORT")
        ? this.prisma.exportRequest.findMany({
            where: exportWhere,
            include: {
              client: { select: { name: true } },
              camera: { select: { name: true } },
              requestedBy: { select: { fullName: true } },
            },
            orderBy: { createdAt: "desc" },
            take: limit * 2,
          })
        : Promise.resolve([]),
      kinds.includes("EVIDENCE")
        ? this.prisma.evidenceProtection.findMany({
            where: evidenceWhere,
            include: {
              client: { select: { name: true } },
              camera: { select: { name: true } },
              requestedBy: { select: { fullName: true } },
            },
            orderBy: { createdAt: "desc" },
            take: limit * 2,
          })
        : Promise.resolve([]),
      countPair(["REQUESTED"], ["REQUESTED"]),
      countPair(["APPROVED", "PROCESSING", "READY"], ["ACTIVE"]),
      countPair(["REJECTED", "EXPIRED", "FAILED"], ["REJECTED", "EXPIRED", "LIFTED"]),
    ]);

    const items: DemandeItem[] = [
      ...exports.map((e) => ({
        id: e.id,
        kind: "EXPORT" as const,
        clientId: e.clientId,
        clientName: e.client?.name ?? null,
        cameraId: e.cameraId,
        cameraName: e.camera?.name ?? null,
        scopeLabel: e.camera?.name ?? "Toutes les caméras",
        periodStart: e.periodStart.toISOString(),
        periodEnd: e.periodEnd.toISOString(),
        receivedAt: e.createdAt.toISOString(),
        status: e.status,
        detailLines: [
          { label: "Demandé par", value: e.requestedBy?.fullName ?? "-" },
          { label: "Motif", value: e.reason ?? "-" },
          ...(e.rejectionReason
            ? [{ label: "Motif en cas de refus", value: e.rejectionReason }]
            : []),
        ],
        incidentReference: null,
        reason: e.reason,
      })),
      ...evidences.map((ev) => ({
        id: ev.id,
        kind: "EVIDENCE" as const,
        clientId: ev.clientId,
        clientName: ev.client?.name ?? null,
        cameraId: ev.cameraId,
        cameraName: ev.camera?.name ?? null,
        scopeLabel: ev.camera?.name ?? "-",
        periodStart: ev.periodStart.toISOString(),
        periodEnd: ev.periodEnd.toISOString(),
        receivedAt: ev.createdAt.toISOString(),
        status: ev.status,
        detailLines: [
          { label: "Incident", value: ev.incidentReference ?? "-" },
          { label: "Motif", value: ev.reason },
          {
            label: "Protégée jusqu'au",
            value: ev.protectedUntil
              ? ev.protectedUntil.toLocaleDateString("fr-FR", { timeZone: "Africa/Douala" })
              : "-",
          },
          { label: "Paiement", value: ev.isPaid ? "Réglé" : "En attente" },
          ...(ev.liftReason ? [{ label: "Motif de levée", value: ev.liftReason }] : []),
        ],
        incidentReference: ev.incidentReference,
        reason: ev.reason,
        renewalRequested: ev.renewalRequested,
      })),
    ]
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice((page - 1) * limit, page * limit);

    const total =
      (kinds.includes("EXPORT")
        ? await this.prisma.exportRequest.count({ where: exportWhere })
        : 0) +
      (kinds.includes("EVIDENCE")
        ? await this.prisma.evidenceProtection.count({ where: evidenceWhere })
        : 0);

    return {
      items,
      total,
      page,
      limit,
      counts: { pending, ongoing, history },
    };
  }

  async reviewExport(
    actor: AuthUser,
    id: string,
    status: "APPROVED" | "REJECTED",
    reason: string | null,
    meta: RequestMeta,
  ): Promise<void> {
    const request = await this.prisma.exportRequest.findUnique({ where: { id } });
    if (!request) throw notFound("EXPORT_NOT_FOUND", "Demande d'export introuvable.");
    if (request.status !== "REQUESTED") {
      throw unprocessable("EXPORT_NOT_PENDING", "Cette demande a déjà été traitée.");
    }
    if (status === "REJECTED" && !reason?.trim()) {
      throw unprocessable("REJECTION_REASON_REQUIRED", "Le motif de refus est requis.");
    }
    await this.prisma.exportRequest.update({
      where: { id },
      data: {
        status,
        reviewedById: actor.id,
        reviewedAt: new Date(),
        rejectionReason: status === "REJECTED" ? reason : null,
      },
    });
    await this.audit.record({
      action: status === "APPROVED" ? "export.approved" : "export.rejected",
      actor: actorOf(actor),
      meta,
      target: {
        type: "export_request",
        id,
        label: `${request.periodStart.toISOString().slice(0, 10)}`,
      },
      clientId: request.clientId,
      reason,
    });
    if (status === "APPROVED") {
      await this.exportJobs.enqueue({ exportRequestId: id });
    }
  }

  async reviewEvidence(
    actor: AuthUser,
    id: string,
    status: "ACTIVE" | "REJECTED",
    reason: string | null,
    meta: RequestMeta,
    options?: { protectedDays?: number; isPaid?: boolean },
  ): Promise<void> {
    const protection = await this.prisma.evidenceProtection.findUnique({ where: { id } });
    if (!protection) throw notFound("EVIDENCE_NOT_FOUND", "Demande de protection introuvable.");
    if (protection.status !== "REQUESTED") {
      throw unprocessable("EVIDENCE_NOT_PENDING", "Cette demande a déjà été traitée.");
    }
    if (status === "REJECTED" && !reason?.trim()) {
      throw unprocessable("REJECTION_REASON_REQUIRED", "Le motif de refus est requis.");
    }
    const validatedAt = new Date();
    await this.prisma.evidenceProtection.update({
      where: { id },
      data:
        status === "ACTIVE"
          ? {
              status,
              validatedById: actor.id,
              validatedAt,
              protectedUntil: new Date(
                validatedAt.getTime() + (options?.protectedDays ?? 30) * DAY_MS,
              ),
              isPaid: options?.isPaid ?? false,
            }
          : { status, validatedById: actor.id, liftReason: reason },
    });
    await this.audit.record({
      action: status === "ACTIVE" ? "evidence.validated" : "evidence.rejected",
      actor: actorOf(actor),
      meta,
      target: { type: "evidence_protection", id },
      clientId: protection.clientId,
      reason,
      metadata:
        status === "ACTIVE"
          ? {
              protectedDays: options?.protectedDays ?? 30,
              protectedUntil: new Date(
                validatedAt.getTime() + (options?.protectedDays ?? 30) * DAY_MS,
              ).toISOString(),
              isPaid: options?.isPaid ?? false,
            }
          : undefined,
    });
  }

  /** Renouvellement accordé par HOMNET : prolonge la protection en cours (CON-06). */
  async renewEvidence(
    actor: AuthUser,
    id: string,
    protectedDays: number,
    meta: RequestMeta,
  ): Promise<void> {
    const protection = await this.prisma.evidenceProtection.findUnique({ where: { id } });
    if (!protection) throw notFound("EVIDENCE_NOT_FOUND", "Demande de protection introuvable.");
    if (protection.status !== "ACTIVE" || !protection.renewalRequested) {
      throw unprocessable(
        "EVIDENCE_NOT_RENEWABLE",
        "Aucun renouvellement n'est demandé pour cette protection.",
      );
    }
    const now = new Date();
    const base =
      protection.protectedUntil && protection.protectedUntil.getTime() > now.getTime()
        ? protection.protectedUntil
        : now;
    const protectedUntil = new Date(base.getTime() + protectedDays * DAY_MS);
    await this.prisma.evidenceProtection.update({
      where: { id },
      data: {
        protectedUntil,
        renewalRequested: false,
        renewalCount: { increment: 1 },
      },
    });
    await this.audit.record({
      action: "evidence.renewed",
      actor: actorOf(actor),
      meta,
      target: { type: "evidence_protection", id },
      clientId: protection.clientId,
      metadata: { protectedDays, protectedUntil: protectedUntil.toISOString() },
    });
  }

  /** Levée anticipée : la protection ne suspend plus la suppression (CON-06). */
  async liftEvidence(
    actor: AuthUser,
    id: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<void> {
    const protection = await this.prisma.evidenceProtection.findUnique({ where: { id } });
    if (!protection) throw notFound("EVIDENCE_NOT_FOUND", "Demande de protection introuvable.");
    if (protection.status !== "ACTIVE") {
      throw unprocessable(
        "EVIDENCE_NOT_ACTIVE",
        "Seule une protection active peut être levée.",
      );
    }
    await this.prisma.evidenceProtection.update({
      where: { id },
      data: { status: "LIFTED", liftedAt: new Date(), liftReason: reason },
    });
    await this.audit.record({
      action: "evidence.lifted",
      actor: actorOf(actor),
      meta,
      target: { type: "evidence_protection", id },
      clientId: protection.clientId,
      reason,
    });
  }

  /** Tâche planifiée : passe EXPIRED les protections dont la durée est écoulée. */
  async expireProtections(
    now = new Date(),
    meta: RequestMeta = SYSTEM_META,
  ): Promise<number> {
    const due = await this.prisma.evidenceProtection.findMany({
      where: { status: "ACTIVE", protectedUntil: { lte: now } },
      select: { id: true, clientId: true },
      take: 200,
    });
    for (const protection of due) {
      const claimed = await this.prisma.evidenceProtection.updateMany({
        where: { id: protection.id, status: "ACTIVE" },
        data: { status: "EXPIRED" },
      });
      if (claimed.count !== 1) continue;
      await this.audit.record({
        action: "evidence.expired",
        actor: SYSTEM_ACTOR,
        meta,
        target: { type: "evidence_protection", id: protection.id },
        clientId: protection.clientId,
      });
    }
    return due.length;
  }

  /** « Prévenir le client » : notification multi-canal pour une caméra hors ligne. */
  async notifyIncident(actor: AuthUser, cameraId: string, meta: RequestMeta): Promise<void> {
    const camera = await this.prisma.camera.findUnique({
      where: { id: cameraId },
      select: {
        id: true,
        name: true,
        clientId: true,
        lastImageAt: true,
        client: { select: { name: true } },
      },
    });
    if (!camera?.clientId) throw notFound("CAMERA_NOT_FOUND", "Caméra introuvable.");
    await this.notifications.notify({
      event: "camera.offline",
      clientId: camera.clientId,
      payload: {
        cameraName: camera.name,
        since: camera.lastImageAt ? fmtSince(camera.lastImageAt) : "un certain temps",
      },
      dedupeKey: `incident:${cameraId}`,
      dedupeWindowSeconds: 3600,
    });
    await this.audit.record({
      action: "supervision.incident.notified",
      actor: actorOf(actor),
      meta,
      target: { type: "camera", id: cameraId, label: camera.name },
      clientId: camera.clientId,
    });
  }

  // -------------------------------------------------------------------------
  // Paramètres
  // -------------------------------------------------------------------------

  async listSettings(): Promise<SettingItem[]> {
    const rows = await this.prisma.setting.findMany({ orderBy: { key: "asc" } });
    return rows.map((s) => ({
      key: s.key,
      value: s.value,
      description: s.description,
      updatedAt: s.updatedAt.toISOString(),
    }));
  }

  async updateSetting(
    actor: AuthUser,
    key: string,
    value: unknown,
    meta: RequestMeta,
  ): Promise<SettingItem> {
    const existing = await this.prisma.setting.findUnique({ where: { key } });
    if (!existing) throw notFound("SETTING_NOT_FOUND", "Paramètre introuvable.");
    const schema = SETTING_VALUE_SCHEMAS[key];
    if (schema) {
      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        const fields = parsed.error.issues.map((issue) => ({
          field: ["value", ...issue.path].join("."),
          message: issue.message,
        }));
        throw new AppException(
          "VALIDATION_ERROR",
          fields[0]?.message ?? "Valeur invalide.",
          HttpStatus.BAD_REQUEST,
          { fields },
        );
      }
      value = parsed.data;
    }
    const updated = await this.prisma.setting.update({
      where: { key },
      data: { value: value as Prisma.InputJsonValue, updatedById: actor.id },
    });
    this.settings.setCached(key, value);
    await this.audit.record({
      action: "setting.updated",
      actor: actorOf(actor),
      meta,
      target: { type: "setting", id: key, label: key },
      metadata: { from: existing.value, to: value },
    });
    const warning = await this.applySetting(key);
    return {
      key: updated.key,
      value: updated.value,
      description: updated.description,
      updatedAt: updated.updatedAt.toISOString(),
      ...(warning ? { warning } : {}),
    };
  }

  /**
   * Effets immédiats d'un paramètre en dehors de la base. La taille maximale de réception est
   * aussi un filtre SFTPGo sur chaque compte caméra : un échec n'annule pas le réglage (l'API
   * contrôle aussi la taille à la réception) mais il est signalé et réessayé au démarrage.
   */
  private async applySetting(key: string): Promise<string | null> {
    if (key !== RECEPTION_SETTINGS.maxFileSizeMb) return null;
    try {
      const { failed } = await this.transferAccounts.alignAccounts();
      if (failed === 0) return null;
      this.logger.warn(`Limite de taille non appliquée à ${failed} compte(s) SFTPGo.`);
      return `Taille enregistrée, mais non appliquée à ${failed} compte(s) caméra sur le serveur de transfert. Nouvel essai au prochain démarrage.`;
    } catch {
      this.logger.warn("Serveur de transfert injoignable : limite de taille non appliquée.");
      return "Taille enregistrée, mais le serveur de transfert est injoignable : elle y sera appliquée au prochain démarrage.";
    }
  }

  // -------------------------------------------------------------------------

  private toSupervisionCamera(
    c: {
      id: string;
      name: string;
      lastImageAt: Date | null;
      captureIntervalSeconds: number;
      client: { name: string } | null;
    },
    activity: CameraActivitySettings,
  ): SupervisionCamera {
    // Passage hors ligne : dernière image + délai propre à la caméra.
    const offlineSince =
      c.lastImageAt === null
        ? null
        : new Date(
            c.lastImageAt.getTime() +
              cameraOfflineDelaySeconds(c.captureIntervalSeconds, activity) * 1_000,
          ).toISOString();
    return {
      id: c.id,
      name: c.name,
      clientName: c.client?.name ?? null,
      lastImageAt: c.lastImageAt?.toISOString() ?? null,
      captureIntervalSeconds: c.captureIntervalSeconds,
      offlineSince,
    };
  }

  private gb(bytes: number): string {
    return `${(bytes / 1024 ** 3).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} To`;
  }
}

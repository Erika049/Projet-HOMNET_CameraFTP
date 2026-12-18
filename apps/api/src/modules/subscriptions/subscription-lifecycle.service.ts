import { Inject, Injectable, Logger } from "@nestjs/common";
import { SUBSCRIPTION_EXPIRY_NOTICE_DAYS } from "@camera-ftp/shared";
import { SYSTEM_META } from "../../common/request-meta";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";
import { NotificationsService } from "../notifications/notifications.service";

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 200;

export interface LifecycleResult {
  /** Rappels d'échéance envoyés. */
  noticed: number;
  /** Abonnements arrivés à échéance, passés en période de grâce. */
  graced: number;
  /** Abonnements dont la période de grâce est finie, passés à l'état expiré. */
  expired: number;
}

/** Date affichée au client : jour calendaire à Douala. */
export function formatDay(at: Date): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Douala", dateStyle: "long" }).format(
    at,
  );
}

/**
 * Plus petit seuil de rappel atteint par une échéance (30 puis 7 jours avant), ou null si
 * l'échéance est encore trop lointaine. Un abonnement créé à 5 jours de l'échéance ne reçoit
 * ainsi que le rappel « 7 jours », pas les deux à la fois.
 */
export function noticeThreshold(endsAt: Date, now: Date): number | null {
  const remaining = endsAt.getTime() - now.getTime();
  if (remaining <= 0) return null;
  const reached = SUBSCRIPTION_EXPIRY_NOTICE_DAYS.filter((d) => remaining <= d * DAY_MS);
  return reached.length ? Math.min(...reached) : null;
}

/**
 * Cycle de vie automatique de l'abonnement (§13.2, ABO-02) :
 * - rappel au client avant l'échéance (§14) ;
 * - à l'échéance : ACTIVE → GRACE_PERIOD, pendant GRACE_PERIOD_DAYS (30 jours, décision
 *   HOMNET) ; la réception des images continue ;
 * - fin de la grâce : GRACE_PERIOD → EXPIRED ; la réception des images (worker d'ingestion) et la
 *   génération de vidéos cessent, les données suivent la politique de conservation.
 * Chaque passage est une mise à jour conditionnelle (statut et échéance relus) : deux exécutions
 * concurrentes ne notifient pas deux fois.
 */
@Injectable()
export class SubscriptionLifecycleService {
  private readonly logger = new Logger(SubscriptionLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async advance(now = new Date()): Promise<LifecycleResult> {
    return {
      noticed: await this.sendNotices(now),
      graced: await this.startGracePeriods(now),
      expired: await this.expireGracePeriods(now),
    };
  }

  private async sendNotices(now: Date): Promise<number> {
    const horizon = new Date(now.getTime() + Math.max(...SUBSCRIPTION_EXPIRY_NOTICE_DAYS) * DAY_MS);
    const due = await this.prisma.subscription.findMany({
      where: { status: "ACTIVE", endsAt: { gt: now, lte: horizon } },
      select: { id: true, clientId: true, endsAt: true, plan: { select: { name: true } } },
      orderBy: { endsAt: "asc" },
      take: BATCH,
    });
    let sent = 0;
    for (const sub of due) {
      const endsAt = sub.endsAt as Date;
      const threshold = noticeThreshold(endsAt, now);
      if (threshold === null) continue;
      try {
        const notifications = await this.notifications.notify({
          event: "subscription.expiring",
          clientId: sub.clientId,
          payload: { offer: sub.plan.name, expiresOn: formatDay(endsAt), daysLeft: threshold },
          // Un rappel par seuil et par période : la clé change si la période est prolongée.
          dedupeKey: `${sub.id}:${endsAt.toISOString()}:${threshold}`,
          dedupeWindowSeconds: Math.ceil((endsAt.getTime() - now.getTime()) / 1000) + 86_400,
        });
        if (notifications.length) sent += 1;
      } catch (error) {
        this.logger.warn(
          `Rappel d'échéance non envoyé pour l'abonnement ${sub.id} : ${(error as Error).message}`,
        );
      }
    }
    return sent;
  }

  private async startGracePeriods(now: Date): Promise<number> {
    const due = await this.prisma.subscription.findMany({
      where: { status: "ACTIVE", endsAt: { lte: now } },
      select: {
        id: true,
        clientId: true,
        endsAt: true,
        client: { select: { code: true } },
        plan: { select: { name: true } },
      },
      take: BATCH,
    });
    let count = 0;
    for (const sub of due) {
      const endsAt = sub.endsAt as Date;
      const graceEndsAt = new Date(endsAt.getTime() + this.config.GRACE_PERIOD_DAYS * DAY_MS);
      const moved = await this.prisma.$transaction(async (db) => {
        const updated = await db.subscription.updateMany({
          where: { id: sub.id, status: "ACTIVE", endsAt },
          data: { status: "GRACE_PERIOD", graceEndsAt },
        });
        if (updated.count !== 1) return false;
        await this.audit.record(
          {
            action: "subscription.grace_started",
            actor: SYSTEM_ACTOR,
            meta: SYSTEM_META,
            target: {
              type: "subscription",
              id: sub.id,
              label: `${sub.client.code} · ${sub.plan.name}`,
            },
            clientId: sub.clientId,
            metadata: { endsAt: endsAt.toISOString(), graceEndsAt: graceEndsAt.toISOString() },
          },
          db,
        );
        return true;
      });
      if (!moved) continue;
      count += 1;
      await this.notifySafely("subscription.grace_started", sub.clientId, {
        offer: sub.plan.name,
        endedOn: formatDay(endsAt),
        graceEndsOn: formatDay(graceEndsAt),
      });
    }
    return count;
  }

  private async expireGracePeriods(now: Date): Promise<number> {
    const due = await this.prisma.subscription.findMany({
      where: { status: "GRACE_PERIOD", graceEndsAt: { lte: now } },
      select: {
        id: true,
        clientId: true,
        graceEndsAt: true,
        client: { select: { code: true } },
        plan: { select: { name: true } },
      },
      take: BATCH,
    });
    let count = 0;
    for (const sub of due) {
      const graceEndsAt = sub.graceEndsAt as Date;
      const moved = await this.prisma.$transaction(async (db) => {
        const updated = await db.subscription.updateMany({
          where: { id: sub.id, status: "GRACE_PERIOD", graceEndsAt },
          data: { status: "EXPIRED" },
        });
        if (updated.count !== 1) return false;
        await this.audit.record(
          {
            action: "subscription.expired",
            actor: SYSTEM_ACTOR,
            meta: SYSTEM_META,
            target: {
              type: "subscription",
              id: sub.id,
              label: `${sub.client.code} · ${sub.plan.name}`,
            },
            clientId: sub.clientId,
            metadata: { graceEndsAt: graceEndsAt.toISOString() },
          },
          db,
        );
        return true;
      });
      if (!moved) continue;
      count += 1;
      await this.notifySafely("subscription.expired", sub.clientId, {
        offer: sub.plan.name,
        expiredOn: formatDay(graceEndsAt),
      });
    }
    return count;
  }

  /** L'état est déjà enregistré : un échec d'envoi est journalisé, pas propagé. */
  private async notifySafely(
    event: "subscription.grace_started" | "subscription.expired",
    clientId: string,
    payload: Record<string, string>,
  ): Promise<void> {
    try {
      await this.notifications.notify({ event, clientId, payload });
    } catch (error) {
      this.logger.warn(
        `Notification ${event} non envoyée au client ${clientId} : ${(error as Error).message}`,
      );
    }
  }
}

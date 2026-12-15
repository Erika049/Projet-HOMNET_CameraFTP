import { Injectable } from "@nestjs/common";
import type { Plan, Prisma, SubscriptionStatus } from "@prisma/client";
import type {
  ClientSubscription,
  SubscriptionEventKind,
  SubscriptionHistoryEntry,
} from "@camera-ftp/shared";
import { conflict, notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { NotificationsService } from "../notifications/notifications.service";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Un seul abonnement non résilié par client (§13.2) : ce sont les statuts « ouverts ». */
const OPEN_STATUSES: SubscriptionStatus[] = ["ACTIVE", "GRACE_PERIOD", "EXPIRED", "SUSPENDED"];

type Db = Prisma.TransactionClient;

const subscriptionInclude = {
  plan: true,
  changes: {
    orderBy: { createdAt: "desc" },
    include: {
      fromPlan: { select: { name: true } },
      toPlan: { select: { name: true } },
      changedBy: { select: { fullName: true } },
    },
  },
} satisfies Prisma.SubscriptionInclude;

type SubscriptionRecord = Prisma.SubscriptionGetPayload<{ include: typeof subscriptionInclude }>;

/**
 * Abonnement d'un client à une offre (§13.2, §13.3) : attribution, renouvellement et
 * changement d'offre. Chaque opération est historisée (subscription_changes) avec sa date
 * d'effet et inscrite au journal d'audit, dans la même transaction.
 */
@Injectable()
export class ClientSubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Abonnement en cours (non résilié) du client, avec son historique. */
  async current(clientId: string, db: Db = this.prisma): Promise<ClientSubscription | null> {
    const record = await this.findOpen(db, clientId);
    return record ? present(record, new Date()) : null;
  }

  /**
   * Attribue une première offre au client. Appelé dans la transaction de création du client
   * (tx fourni) ou seul, pour un client qui n'a pas encore d'abonnement.
   */
  async assign(
    actor: AuthUser,
    clientId: string,
    planId: string,
    meta: RequestMeta,
    tx?: Db,
  ): Promise<void> {
    const run = async (db: Db) => {
      const client = await this.findClient(db, clientId);
      if (await this.findOpen(db, clientId)) {
        throw conflict(
          "SUBSCRIPTION_EXISTS",
          "Ce client a déjà un abonnement : renouvelez-le ou changez d'offre.",
        );
      }
      const plan = await this.activePlan(db, planId);
      const now = new Date();
      const endsAt = periodEnd(now, plan);
      const created = await db.subscription.create({
        data: {
          clientId,
          planId: plan.id,
          status: "ACTIVE",
          startsAt: now,
          endsAt,
          changes: {
            create: {
              fromPlanId: null,
              toPlanId: plan.id,
              changedById: actor.id,
              effectiveAt: now,
            },
          },
        },
      });
      await this.audit.record(
        {
          action: "subscription.assigned",
          actor: actorOf(actor),
          meta,
          target: { type: "subscription", id: created.id, label: `${client.code} · ${plan.name}` },
          clientId,
          metadata: { plan: plan.code, endsAt: endsAt?.toISOString() ?? null },
        },
        db,
      );
    };
    if (tx) await run(tx);
    else await this.prisma.$transaction(run);
  }

  /**
   * Renouvelle l'abonnement. Avant l'échéance : prolonge la même offre d'une période, à partir
   * de l'échéance actuelle. Après l'échéance : ouvre une nouvelle période dès maintenant, avec
   * la même offre ou une autre (cas du client qui change d'offre en fin de forfait).
   */
  async renew(actor: AuthUser, clientId: string, planId: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (db) => {
      const client = await this.findClient(db, clientId);
      const current = await this.requireOpen(db, clientId);
      const now = new Date();
      const ended = isEnded(current, now);
      const samePlan = planId === current.planId;

      if (!ended && !samePlan) {
        throw unprocessable(
          "SUBSCRIPTION_RENEW_SAME_PLAN",
          "Avant l'échéance, le renouvellement prolonge l'offre actuelle. Pour changer d'offre dès maintenant, utilisez « Changer d'offre ».",
        );
      }
      if (!ended && current.endsAt === null) {
        throw conflict(
          "SUBSCRIPTION_NOT_RENEWABLE",
          "Cet abonnement n'a pas d'échéance : il n'y a rien à renouveler.",
        );
      }
      // Le client garde son offre même si elle n'est plus proposée ; une autre offre doit être active.
      const plan = samePlan ? current.plan : await this.activePlan(db, planId);
      if (!samePlan) await this.checkCameraLimit(db, clientId, plan);

      const start = ended ? now : (current.endsAt as Date);
      const endsAt = periodEnd(start, plan);
      await this.claim(db, current, {
        planId: plan.id,
        status: "ACTIVE",
        startsAt: ended ? now : current.startsAt,
        endsAt,
        graceEndsAt: null,
      });
      await db.subscriptionChange.create({
        data: {
          subscriptionId: current.id,
          fromPlanId: current.planId,
          toPlanId: plan.id,
          changedById: actor.id,
          effectiveAt: start,
        },
      });
      await this.audit.record(
        {
          action: "subscription.renewed",
          actor: actorOf(actor),
          meta,
          target: { type: "subscription", id: current.id, label: `${client.code} · ${plan.name}` },
          clientId,
          metadata: {
            fromPlan: current.plan.code,
            toPlan: plan.code,
            periodStart: start.toISOString(),
            periodEnd: endsAt?.toISOString() ?? null,
            afterExpiry: ended,
          },
        },
        db,
      );
    });
  }

  /**
   * Change d'offre en cours de période : effet immédiat (nouveaux droits appliqués tout de
   * suite, §13.3), échéance inchangée. Le client est informé, avec la nouvelle durée de
   * conservation si elle baisse.
   */
  async change(
    actor: AuthUser,
    clientId: string,
    planId: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<void> {
    const { previous, next } = await this.prisma.$transaction(async (db) => {
      const client = await this.findClient(db, clientId);
      const current = await this.requireOpen(db, clientId);
      const now = new Date();
      if (isEnded(current, now)) {
        throw unprocessable(
          "SUBSCRIPTION_ENDED",
          "L'abonnement est arrivé à échéance : utilisez « Renouveler » pour choisir l'offre de la nouvelle période.",
        );
      }
      if (planId === current.planId) {
        throw unprocessable("SUBSCRIPTION_SAME_PLAN", "Le client a déjà cette offre.");
      }
      const plan = await this.activePlan(db, planId);
      await this.checkCameraLimit(db, clientId, plan);

      await this.claim(db, current, { planId: plan.id });
      await db.subscriptionChange.create({
        data: {
          subscriptionId: current.id,
          fromPlanId: current.planId,
          toPlanId: plan.id,
          changedById: actor.id,
          effectiveAt: now,
          reason,
        },
      });
      await this.audit.record(
        {
          action: "subscription.changed",
          actor: actorOf(actor),
          meta,
          target: { type: "subscription", id: current.id, label: `${client.code} · ${plan.name}` },
          clientId,
          metadata: { fromPlan: current.plan.code, toPlan: plan.code, reason },
        },
        db,
      );
      return { previous: current.plan, next: plan };
    });

    const before = totalRetention(previous);
    const after = totalRetention(next);
    await this.notifications.notify({
      event: "subscription.changed",
      clientId,
      payload: {
        previousOffer: previous.name,
        offer: next.name,
        retentionNotice:
          after < before
            ? `La durée de conservation de vos images passe de ${before} à ${after} jours.`
            : "",
      },
    });
  }

  // ---------------------------------------------------------------------------

  private findOpen(db: Db, clientId: string): Promise<SubscriptionRecord | null> {
    return db.subscription.findFirst({
      where: { clientId, status: { in: OPEN_STATUSES } },
      orderBy: { startsAt: "desc" },
      include: subscriptionInclude,
    });
  }

  private async requireOpen(db: Db, clientId: string): Promise<SubscriptionRecord> {
    const record = await this.findOpen(db, clientId);
    if (!record) {
      throw notFound(
        "SUBSCRIPTION_NOT_FOUND",
        "Ce client n'a pas d'abonnement : attribuez-lui d'abord une offre.",
      );
    }
    return record;
  }

  private async findClient(db: Db, clientId: string) {
    const client = await db.client.findUnique({
      where: { id: clientId },
      select: { id: true, code: true, status: true },
    });
    if (!client) throw notFound("CLIENT_NOT_FOUND", "Client introuvable.");
    if (client.status === "TERMINATING" || client.status === "TERMINATED") {
      throw unprocessable(
        "CLIENT_TERMINATION",
        "Ce client est en résiliation : son abonnement ne peut plus être modifié.",
      );
    }
    return client;
  }

  private async activePlan(db: Db, planId: string): Promise<Plan> {
    const plan = await db.plan.findUnique({ where: { id: planId } });
    if (!plan || !plan.isActive) {
      throw unprocessable("PLAN_UNAVAILABLE", "Cette offre n'existe pas ou n'est plus proposée.");
    }
    return plan;
  }

  /** L'offre visée doit couvrir les caméras déjà rattachées au client. */
  private async checkCameraLimit(db: Db, clientId: string, plan: Plan): Promise<void> {
    if (plan.maxCameras === null) return;
    const cameras = await db.camera.count({ where: { clientId, status: { not: "DETACHED" } } });
    if (cameras > plan.maxCameras) {
      throw unprocessable(
        "PLAN_CAMERA_LIMIT",
        `Le client a ${cameras} caméras ; l'offre ${plan.name} en autorise ${plan.maxCameras}. Détachez des caméras avant de changer d'offre.`,
      );
    }
  }

  /** Mise à jour conditionnelle : refuse si l'abonnement a changé depuis sa lecture. */
  private async claim(
    db: Db,
    current: SubscriptionRecord,
    data: Prisma.SubscriptionUncheckedUpdateManyInput,
  ): Promise<void> {
    const updated = await db.subscription.updateMany({
      where: { id: current.id, updatedAt: current.updatedAt },
      data,
    });
    if (updated.count !== 1) {
      throw conflict(
        "SUBSCRIPTION_CONFLICT",
        "L'abonnement vient d'être modifié par ailleurs. Rechargez la fiche et recommencez.",
      );
    }
  }
}

function periodEnd(start: Date, plan: Pick<Plan, "validityDays">): Date | null {
  return plan.validityDays ? new Date(start.getTime() + plan.validityDays * DAY_MS) : null;
}

function isEnded(record: Pick<SubscriptionRecord, "status" | "endsAt">, now: Date): boolean {
  return (
    record.status === "EXPIRED" ||
    record.status === "GRACE_PERIOD" ||
    (record.endsAt !== null && record.endsAt <= now)
  );
}

function totalRetention(plan: Pick<Plan, "retentionDays" | "extendedRetentionDays">): number {
  return plan.retentionDays + plan.extendedRetentionDays;
}

function eventKind(fromPlanId: string | null, toPlanId: string): SubscriptionEventKind {
  if (fromPlanId === null) return "ASSIGNED";
  return fromPlanId === toPlanId ? "RENEWED" : "CHANGED";
}

export function present(record: SubscriptionRecord, now: Date): ClientSubscription {
  const history: SubscriptionHistoryEntry[] = record.changes.map((c) => ({
    id: c.id,
    kind: eventKind(c.fromPlanId, c.toPlanId),
    fromPlanName: c.fromPlan?.name ?? null,
    toPlanName: c.toPlan.name,
    effectiveAt: c.effectiveAt.toISOString(),
    reason: c.reason,
    changedBy: c.changedBy?.fullName ?? null,
  }));
  return {
    id: record.id,
    planId: record.planId,
    planCode: record.plan.code,
    planName: record.plan.name,
    status: record.status,
    startsAt: record.startsAt.toISOString(),
    endsAt: record.endsAt?.toISOString() ?? null,
    ended: isEnded(record, now),
    history,
  };
}

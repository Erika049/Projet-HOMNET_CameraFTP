import { Injectable } from "@nestjs/common";
import type { Plan, Prisma, SubscriptionStatus } from "@prisma/client";
import type {
  ClientSubscription,
  SubscriptionEventKind,
  SubscriptionHistoryEntry,
  SubscriptionTermsInput,
} from "@camera-ftp/shared";
import { conflict, notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { NotificationsService } from "../notifications/notifications.service";

const DAY_MS = 24 * 60 * 60 * 1000;
const DOUALA_OFFSET_MS = 60 * 60 * 1000; // Africa/Douala = UTC+1, sans heure d'été
/** Une période peut démarrer au plus un an avant ou après aujourd'hui. */
const MAX_START_SHIFT_DAYS = 365;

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
    terms: SubscriptionTermsInput,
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
      const startsAt = periodStart(terms.startsOn, now);
      const endsAt = periodEnd(startsAt, plan, terms.durationDays, now);
      const priceAmount = terms.priceAmount ?? null;
      const created = await db.subscription.create({
        data: {
          clientId,
          planId: plan.id,
          status: "ACTIVE",
          startsAt,
          endsAt,
          priceAmount,
          changes: {
            create: {
              fromPlanId: null,
              toPlanId: plan.id,
              changedById: actor.id,
              effectiveAt: startsAt,
              periodEndsAt: endsAt,
              priceAmount,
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
          metadata: {
            plan: plan.code,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt?.toISOString() ?? null,
            priceAmount,
          },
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
  async renew(
    actor: AuthUser,
    clientId: string,
    planId: string,
    terms: SubscriptionTermsInput,
    meta: RequestMeta,
  ): Promise<void> {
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
      if (!ended && terms.startsOn !== undefined) {
        throw unprocessable(
          "SUBSCRIPTION_START_FIXED",
          "Avant l'échéance, la nouvelle période démarre à l'échéance actuelle : la date de début ne se choisit pas.",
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

      const start = ended ? periodStart(terms.startsOn, now) : (current.endsAt as Date);
      const endsAt = periodEnd(start, plan, terms.durationDays, now);
      // Montant absent : celui de la période précédente pour la même offre, sinon non renseigné.
      const priceAmount =
        terms.priceAmount !== undefined ? terms.priceAmount : samePlan ? current.priceAmount : null;
      await this.claim(db, current, {
        planId: plan.id,
        // Une suspension n'est levée que par « Reprendre » : le renouvellement la conserve.
        status: current.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
        startsAt: ended ? start : current.startsAt,
        endsAt,
        graceEndsAt: null,
        priceAmount,
      });
      await db.subscriptionChange.create({
        data: {
          subscriptionId: current.id,
          fromPlanId: current.planId,
          toPlanId: plan.id,
          changedById: actor.id,
          effectiveAt: start,
          periodEndsAt: endsAt,
          priceAmount,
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
            priceAmount,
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
    priceAmount: number | null | undefined,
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

      // Montant absent : inchangé.
      const price = priceAmount !== undefined ? priceAmount : current.priceAmount;
      await this.claim(db, current, { planId: plan.id, priceAmount: price });
      await db.subscriptionChange.create({
        data: {
          subscriptionId: current.id,
          fromPlanId: current.planId,
          toPlanId: plan.id,
          changedById: actor.id,
          effectiveAt: now,
          periodEndsAt: current.endsAt,
          priceAmount: price,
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
          metadata: {
            fromPlan: current.plan.code,
            toPlan: plan.code,
            reason,
            priceAmount: price,
          },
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

  /**
   * Suspension par HOMNET (§13.2) : la réception des images et la génération de vidéos sont
   * bloquées (seuls ACTIVE et GRACE_PERIOD les autorisent) ; les données restent consultables.
   */
  async suspend(
    actor: AuthUser,
    clientId: string,
    reason: string,
    meta: RequestMeta,
  ): Promise<void> {
    const plan = await this.prisma.$transaction(async (db) => {
      const client = await this.findClient(db, clientId);
      const current = await this.requireOpen(db, clientId);
      if (current.status === "SUSPENDED") {
        throw conflict("SUBSCRIPTION_ALREADY_SUSPENDED", "Cet abonnement est déjà suspendu.");
      }
      if (current.status === "EXPIRED") {
        throw unprocessable(
          "SUBSCRIPTION_EXPIRED",
          "Cet abonnement a expiré : ses droits sont déjà bloqués. Renouvelez-le pour les rétablir.",
        );
      }
      await this.claim(db, current, { status: "SUSPENDED" });
      await this.audit.record(
        {
          action: "subscription.suspended",
          actor: actorOf(actor),
          meta,
          target: {
            type: "subscription",
            id: current.id,
            label: `${client.code} · ${current.plan.name}`,
          },
          clientId,
          reason,
          metadata: { previousStatus: current.status },
        },
        db,
      );
      return current.plan;
    });
    await this.notifications.notify({
      event: "subscription.suspended",
      clientId,
      payload: { offer: plan.name, reason },
    });
  }

  /**
   * Reprise après suspension : l'abonnement redevient actif. Si son échéance est passée entre-temps,
   * la tâche du cycle de vie le fera passer en période de grâce, comme tout abonnement échu.
   */
  async resume(actor: AuthUser, clientId: string, meta: RequestMeta): Promise<void> {
    const plan = await this.prisma.$transaction(async (db) => {
      const client = await this.findClient(db, clientId);
      const current = await this.requireOpen(db, clientId);
      if (current.status !== "SUSPENDED") {
        throw conflict("SUBSCRIPTION_NOT_SUSPENDED", "Cet abonnement n'est pas suspendu.");
      }
      await this.claim(db, current, { status: "ACTIVE", graceEndsAt: null });
      await this.audit.record(
        {
          action: "subscription.resumed",
          actor: actorOf(actor),
          meta,
          target: {
            type: "subscription",
            id: current.id,
            label: `${client.code} · ${current.plan.name}`,
          },
          clientId,
        },
        db,
      );
      return current.plan;
    });
    await this.notifications.notify({
      event: "subscription.resumed",
      clientId,
      payload: { offer: plan.name },
    });
  }

  /**
   * Une caméra de plus pour ce client (création ou transfert de propriété) : refusée si son
   * offre en vigueur en compte déjà le maximum (ABO-03, §13.4). Sans abonnement, aucune limite
   * n'est connue ; la réception refusera alors les images (CAM-11).
   */
  async assertCameraCapacity(clientId: string, db: Db = this.prisma): Promise<void> {
    const record = await this.findOpen(db, clientId);
    const max = record?.plan.maxCameras ?? null;
    if (!record || max === null) return;
    const cameras = await db.camera.count({ where: { clientId, status: { not: "DETACHED" } } });
    if (cameras >= max) {
      throw unprocessable(
        "PLAN_CAMERA_LIMIT_REACHED",
        `Ce client a déjà ${cameras} caméra${cameras > 1 ? "s" : ""} ; son offre ${record.plan.name} en autorise ${max}. Changez d'offre ou détachez une caméra.`,
      );
    }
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

/** Jour calendaire à Douala (AAAA-MM-JJ). */
function doualaDay(date: Date): string {
  return new Date(date.getTime() + DOUALA_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Début de période : maintenant si le jour choisi est aujourd'hui (ou absent), sinon minuit
 * (heure de Douala) du jour choisi, à un an au plus d'aujourd'hui.
 */
export function periodStart(startsOn: string | undefined, now: Date): Date {
  if (startsOn === undefined || startsOn === doualaDay(now)) return now;
  const midnightUtc = new Date(`${startsOn}T00:00:00.000Z`);
  // Refuse les dates inexistantes (31/02…), que Date reporterait sur le mois suivant.
  if (Number.isNaN(midnightUtc.getTime()) || midnightUtc.toISOString().slice(0, 10) !== startsOn) {
    throw unprocessable("SUBSCRIPTION_START_INVALID", "Date de début invalide.");
  }
  const start = new Date(midnightUtc.getTime() - DOUALA_OFFSET_MS);
  if (Math.abs(start.getTime() - now.getTime()) > MAX_START_SHIFT_DAYS * DAY_MS) {
    throw unprocessable(
      "SUBSCRIPTION_START_RANGE",
      "La date de début doit se situer à moins d'un an d'aujourd'hui.",
    );
  }
  return start;
}

/**
 * Échéance : début + durée choisie (par défaut celle de l'offre ; null = sans échéance).
 * Une période déjà terminée est refusée.
 */
export function periodEnd(
  start: Date,
  plan: Pick<Plan, "validityDays">,
  durationDays: number | null | undefined,
  now: Date,
): Date | null {
  const days = durationDays === undefined ? plan.validityDays : durationDays;
  if (days === null) return null;
  const end = new Date(start.getTime() + days * DAY_MS);
  if (end <= now) {
    throw unprocessable(
      "SUBSCRIPTION_PERIOD_PAST",
      "Avec cette date de début et cette durée, la période serait déjà terminée.",
    );
  }
  return end;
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
    periodEndsAt: c.periodEndsAt?.toISOString() ?? null,
    priceAmount: c.priceAmount,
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
    graceEndsAt:
      record.status === "GRACE_PERIOD" ? (record.graceEndsAt?.toISOString() ?? null) : null,
    priceAmount: record.priceAmount,
    currency: record.currency,
    history,
  };
}

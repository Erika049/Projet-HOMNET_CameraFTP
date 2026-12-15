import { Injectable } from "@nestjs/common";
import type {
  ClientSubscription,
  SubscriptionActionInput,
  SubscriptionAssignInput,
  SubscriptionChangePlanInput,
} from "@camera-ftp/shared";
import { SubscriptionStatus } from "@prisma/client";
import { conflict, notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";

/** Statuts qui bloquent l'attribution d'une nouvelle offre (§13.2). */
const OPEN_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.GRACE_PERIOD,
  SubscriptionStatus.SUSPENDED,
];

const DAY_MS = 86_400_000;

/**
 * Abonnements client (ABO-02, §13.2-13.3) : attribution d'une offre, changement
 * d'offre historisé et transitions manuelles de statut. Le cycle de vie
 * automatique (fin → grâce → expiré) est assuré par `SubscriptionLifecycleScheduler`.
 */
@Injectable()
export class ClientSubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async getForClient(clientId: string): Promise<ClientSubscription | null> {
    const subscription = await this.prisma.subscription.findFirst({
      where: { clientId },
      orderBy: { startsAt: "desc" },
      include: {
        plan: { select: { id: true, code: true, name: true } },
        changes: {
          orderBy: { effectiveAt: "desc" },
          take: 50,
          include: {
            fromPlan: { select: { name: true } },
            toPlan: { select: { name: true } },
          },
        },
      },
    });
    if (!subscription) return null;
    return {
      id: subscription.id,
      status: subscription.status,
      startsAt: subscription.startsAt.toISOString(),
      endsAt: subscription.endsAt?.toISOString() ?? null,
      graceEndsAt: subscription.graceEndsAt?.toISOString() ?? null,
      terminatedAt: subscription.terminatedAt?.toISOString() ?? null,
      plan: subscription.plan,
      changes: subscription.changes.map((c) => ({
        id: c.id,
        fromPlanName: c.fromPlan?.name ?? null,
        toPlanName: c.toPlan.name,
        effectiveAt: c.effectiveAt.toISOString(),
        reason: c.reason,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  }

  async assign(
    actor: AuthUser,
    clientId: string,
    input: SubscriptionAssignInput,
    meta: RequestMeta,
  ): Promise<ClientSubscription> {
    const client = await this.prisma.client.findUnique({ where: { id: clientId } });
    if (!client) throw notFound("CLIENT_NOT_FOUND", "Client introuvable.");

    const open = await this.prisma.subscription.findFirst({
      where: { clientId, status: { in: OPEN_STATUSES } },
      select: { id: true },
    });
    if (open) {
      throw conflict(
        "SUBSCRIPTION_ALREADY_ACTIVE",
        "Ce client a déjà un abonnement en cours. Changez d'offre plutôt que d'en créer un second.",
      );
    }

    const plan = await this.prisma.plan.findUnique({ where: { id: input.planId } });
    if (!plan || !plan.isActive) {
      throw unprocessable("PLAN_UNAVAILABLE", "Cette offre n'est pas disponible.");
    }

    const startsAt = input.startsAt ? new Date(input.startsAt) : new Date();
    const endsAt = input.endsAt
      ? new Date(input.endsAt)
      : plan.validityDays
        ? new Date(startsAt.getTime() + plan.validityDays * DAY_MS)
        : null;
    if (endsAt && endsAt <= startsAt) {
      throw unprocessable("SUBSCRIPTION_DATES", "La fin d'abonnement doit être postérieure au début.");
    }

    const subscription = await this.prisma.subscription.create({
      data: {
        clientId,
        planId: plan.id,
        status: SubscriptionStatus.ACTIVE,
        startsAt,
        endsAt,
      },
    });

    await this.audit.record({
      action: "subscription.assigned",
      actor: actorOf(actor),
      meta,
      target: { type: "subscription", id: subscription.id, label: `${client.name} · ${plan.name}` },
      clientId,
      metadata: {
        planCode: plan.code,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt?.toISOString() ?? null,
      },
    });

    return (await this.getForClient(clientId))!;
  }

  async changePlan(
    actor: AuthUser,
    subscriptionId: string,
    input: SubscriptionChangePlanInput,
    meta: RequestMeta,
  ): Promise<ClientSubscription> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
      include: { plan: true, client: { select: { id: true, name: true } } },
    });
    if (!subscription) throw notFound("SUBSCRIPTION_NOT_FOUND", "Abonnement introuvable.");
    if (!["ACTIVE", "GRACE_PERIOD", "SUSPENDED"].includes(subscription.status)) {
      throw unprocessable(
        "SUBSCRIPTION_CLOSED",
        "Cet abonnement est terminé : impossible de changer d'offre.",
      );
    }
    if (subscription.planId === input.planId) {
      throw unprocessable("SAME_PLAN", "Le client est déjà sur cette offre.");
    }

    const plan = await this.prisma.plan.findUnique({ where: { id: input.planId } });
    if (!plan || !plan.isActive) {
      throw unprocessable("PLAN_UNAVAILABLE", "Cette offre n'est pas disponible.");
    }

    const effectiveAt = input.effectiveAt ? new Date(input.effectiveAt) : new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({
        where: { id: subscriptionId },
        data: { planId: plan.id },
      });
      await tx.subscriptionChange.create({
        data: {
          subscriptionId,
          fromPlanId: subscription.planId,
          toPlanId: plan.id,
          changedById: actor.id,
          effectiveAt,
          reason: input.reason ?? null,
        },
      });
    });

    await this.audit.record({
      action: "subscription.plan_changed",
      actor: actorOf(actor),
      meta,
      target: {
        type: "subscription",
        id: subscriptionId,
        label: `${subscription.client.name} · ${subscription.plan.name} → ${plan.name}`,
      },
      clientId: subscription.clientId,
      reason: input.reason ?? null,
      metadata: {
        fromPlan: subscription.plan.code,
        toPlan: plan.code,
        effectiveAt: effectiveAt.toISOString(),
      },
    });

    return (await this.getForClient(subscription.clientId))!;
  }

  async setStatus(
    actor: AuthUser,
    subscriptionId: string,
    action: "suspend" | "reactivate",
    input: SubscriptionActionInput,
    meta: RequestMeta,
  ): Promise<ClientSubscription> {
    const subscription = await this.prisma.subscription.findUnique({
      where: { id: subscriptionId },
      include: { plan: true, client: { select: { id: true, name: true } } },
    });
    if (!subscription) throw notFound("SUBSCRIPTION_NOT_FOUND", "Abonnement introuvable.");

    const target =
      action === "suspend" ? SubscriptionStatus.SUSPENDED : SubscriptionStatus.ACTIVE;
    const allowedFrom: SubscriptionStatus[] =
      action === "suspend"
        ? [SubscriptionStatus.ACTIVE, SubscriptionStatus.GRACE_PERIOD]
        : [SubscriptionStatus.SUSPENDED];
    if (!allowedFrom.includes(subscription.status)) {
      throw unprocessable(
        "SUBSCRIPTION_STATE",
        action === "suspend"
          ? "Seul un abonnement actif peut être suspendu."
          : "Seul un abonnement suspendu peut être réactivé.",
      );
    }

    await this.prisma.subscription.update({
      where: { id: subscriptionId },
      data: { status: target },
    });

    await this.audit.record({
      action: `subscription.${action === "suspend" ? "suspended" : "reactivated"}`,
      actor: actorOf(actor),
      meta,
      target: {
        type: "subscription",
        id: subscriptionId,
        label: `${subscription.client.name} · ${subscription.plan.name}`,
      },
      clientId: subscription.clientId,
      reason: input.reason,
      metadata: { from: subscription.status, to: target },
    });

    return (await this.getForClient(subscription.clientId))!;
  }
}

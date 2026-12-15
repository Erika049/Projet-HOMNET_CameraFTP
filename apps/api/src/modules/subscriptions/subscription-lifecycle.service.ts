import { Injectable, Logger } from "@nestjs/common";
import { SubscriptionStatus } from "@prisma/client";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { SYSTEM_META } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";

const DAY_MS = 86_400_000;
const DEFAULT_GRACE_DAYS = 30;

/**
 * Cycle de vie automatique des abonnements (ABO-02, §13.2) :
 * ACTIVE arrivé à `endsAt` → GRACE_PERIOD (jusqu'à `graceEndsAt`),
 * puis GRACE_PERIOD arrivé à échéance → EXPIRED.
 * Les passages SUSPENDED et TERMINATED restent des décisions manuelles.
 */
@Injectable()
export class SubscriptionLifecycleService {
  private readonly logger = new Logger(SubscriptionLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: PlatformSettingsService,
  ) {}

  async runOnce(now: Date = new Date()): Promise<{ toGrace: number; expired: number }> {
    const graceDays = await this.settings.getNumber(
      "subscription.grace_days",
      DEFAULT_GRACE_DAYS,
    );
    let toGrace = 0;
    let expired = 0;

    // ACTIVE dont la fin est dépassée → période de grâce.
    const ending = await this.prisma.subscription.findMany({
      where: { status: SubscriptionStatus.ACTIVE, endsAt: { lte: now } },
      include: { plan: { select: { code: true, name: true } }, client: { select: { id: true, name: true } } },
      take: 200,
    });
    for (const sub of ending) {
      const graceEndsAt = new Date(
        (sub.endsAt ?? sub.startsAt).getTime() + graceDays * DAY_MS,
      );
      await this.prisma.subscription.update({
        where: { id: sub.id },
        data: { status: SubscriptionStatus.GRACE_PERIOD, graceEndsAt },
      });
      toGrace += 1;
      await this.auditSafely(sub.id, sub.clientId, sub.client.name, sub.plan.name, {
        from: "ACTIVE",
        to: "GRACE_PERIOD",
        graceEndsAt: graceEndsAt.toISOString(),
      });
    }

    // GRACE_PERIOD arrivé à échéance → expiré.
    const expiring = await this.prisma.subscription.findMany({
      where: {
        status: SubscriptionStatus.GRACE_PERIOD,
        OR: [{ graceEndsAt: { lte: now } }, { graceEndsAt: null, endsAt: { lte: now } }],
      },
      include: { plan: { select: { code: true, name: true } }, client: { select: { id: true, name: true } } },
      take: 200,
    });
    for (const sub of expiring) {
      await this.prisma.subscription.update({
        where: { id: sub.id },
        data: { status: SubscriptionStatus.EXPIRED },
      });
      expired += 1;
      await this.auditSafely(sub.id, sub.clientId, sub.client.name, sub.plan.name, {
        from: "GRACE_PERIOD",
        to: "EXPIRED",
      });
    }

    if (toGrace + expired > 0) {
      this.logger.log(
        JSON.stringify({ msg: "Subscription lifecycle run", toGrace, expired }),
      );
    }
    return { toGrace, expired };
  }

  private async auditSafely(
    subscriptionId: string,
    clientId: string,
    clientName: string,
    planName: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.recordSafely({
      action: "subscription.lifecycle_changed",
      actor: SYSTEM_ACTOR,
      meta: SYSTEM_META,
      target: { type: "subscription", id: subscriptionId, label: `${clientName} · ${planName}` },
      clientId,
      metadata,
    });
  }
}

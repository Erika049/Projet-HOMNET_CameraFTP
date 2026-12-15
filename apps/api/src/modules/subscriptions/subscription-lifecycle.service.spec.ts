import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { PrismaService } from "../../database/prisma.service";
import type { AuditService } from "../audit/audit.service";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service";

const NOW = new Date("2026-12-15T12:00:00.000Z");
const DAY = 86_400_000;

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    clientId: "client-1",
    planId: "plan-1",
    status: "ACTIVE",
    startsAt: new Date(NOW.getTime() - 40 * DAY),
    endsAt: new Date(NOW.getTime() - DAY), // expiré hier
    graceEndsAt: null,
    client: { id: "client-1", name: "Client Test" },
    plan: { code: "PREMIUM", name: "Premium" },
    ...overrides,
  };
}

function harness(ending: unknown[], expiring: unknown[]) {
  const updates: { id: string; data: Record<string, unknown> }[] = [];
  const audits: { action: string; metadata?: Record<string, unknown> }[] = [];
  const prisma = {
    subscription: {
      findMany: jest
        .fn()
        .mockResolvedValueOnce(ending)
        .mockResolvedValueOnce(expiring),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        updates.push({ id: where.id, data });
        return {};
      }),
    },
  } as unknown as PrismaService;
  const audit = {
    recordSafely: jest.fn(async (input: { action: string; metadata?: Record<string, unknown> }) => {
      audits.push(input);
    }),
  } as unknown as AuditService;
  const settings = {
    getNumber: jest.fn(async (_k: string, fb: number) => fb),
  } as unknown as PlatformSettingsService;
  return {
    service: new SubscriptionLifecycleService(prisma, audit, settings),
    updates,
    audits,
  };
}

describe("SubscriptionLifecycleService", () => {
  it("passe ACTIVE → GRACE_PERIOD avec une grâce de 30 jours par défaut", async () => {
    const { service, updates } = harness([subscription()], []);
    const result = await service.runOnce(NOW);
    expect(result.toGrace).toBe(1);
    expect(updates[0]!.data.status).toBe("GRACE_PERIOD");
    const graceEnds = updates[0]!.data.graceEndsAt as Date;
    expect(graceEnds.getTime()).toBe(NOW.getTime() - DAY + 30 * DAY);
  });

  it("respecte le réglage subscription.grace_days", async () => {
    const ending = [subscription()];
    const { service, updates } = harness(ending, []);
    // surcharge getNumber pour ce test
    (service as unknown as { settings: PlatformSettingsService }).settings = {
      getNumber: async () => 15,
    } as unknown as PlatformSettingsService;
    await service.runOnce(NOW);
    expect((updates[0]!.data.graceEndsAt as Date).getTime()).toBe(
      NOW.getTime() - DAY + 15 * DAY,
    );
  });

  it("passe GRACE_PERIOD → EXPIRED à échéance de la grâce", async () => {
    const inGrace = subscription({
      status: "GRACE_PERIOD",
      graceEndsAt: new Date(NOW.getTime() - DAY),
    });
    const { service, updates } = harness([], [inGrace]);
    const result = await service.runOnce(NOW);
    expect(result.expired).toBe(1);
    expect(updates[0]!.data.status).toBe("EXPIRED");
  });

  it("expire aussi une grâce sans graceEndsAt si endsAt est dépassé", async () => {
    const legacy = subscription({ status: "GRACE_PERIOD", graceEndsAt: null });
    const { service, updates } = harness([], [legacy]);
    const result = await service.runOnce(NOW);
    expect(result.expired).toBe(1);
    expect(updates[0]!.data.status).toBe("EXPIRED");
  });

  it("ne touche à rien quand aucune transition n'est due", async () => {
    const { service, updates, audits } = harness([], []);
    const result = await service.runOnce(NOW);
    expect(result).toEqual({ toGrace: 0, expired: 0 });
    expect(updates).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });
});

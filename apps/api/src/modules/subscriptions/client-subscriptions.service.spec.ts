import type { PrismaService } from "../../database/prisma.service";
import type { AuditService } from "../audit/audit.service";
import type { AuthUser } from "../identity/auth.decorators";
import { ClientSubscriptionsService } from "./client-subscriptions.service";

const actor = {
  id: "admin-1",
  role: "ADMIN",
  label: "Admin",
} as unknown as AuthUser;
const meta = { ip: null, userAgent: "test", requestId: null };

function harness(subscriptions: unknown[] = []) {
  const created: unknown[] = [];
  const changes: unknown[] = [];
  const audits: { action: string }[] = [];
  const prisma = {
    client: { findUnique: jest.fn(async () => ({ id: "client-1", name: "Client Test" })) },
    subscription: {
      findFirst: jest.fn(async () => subscriptions[0] ?? null),
      findUnique: jest.fn(async () => subscriptions[0] ?? null),
      create: jest.fn(async ({ data }: { data: unknown }) => {
        created.push(data);
        return { id: "sub-new", ...(data as object) };
      }),
      update: jest.fn(async () => ({})),
    },
    subscriptionChange: {
      create: jest.fn(async ({ data }: { data: unknown }) => {
        changes.push(data);
        return {};
      }),
    },
    plan: {
      findUnique: jest.fn(async ({ where }: { where: { id: string } }) =>
        where.id === "plan-premium"
          ? {
              id: "plan-premium",
              code: "PREMIUM",
              name: "Premium",
              isActive: true,
              retentionDays: 7,
              extendedRetentionDays: 30,
              validityDays: 365,
            }
          : null,
      ),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        subscription: { update: jest.fn(async () => ({})) },
        subscriptionChange: { create: jest.fn(async () => ({})) },
      }),
    ),
  } as unknown as PrismaService;
  const audit = {
    record: jest.fn(async (input: { action: string }) => {
      audits.push(input);
    }),
  } as unknown as AuditService;
  return { service: new ClientSubscriptionsService(prisma, audit), created, changes, audits };
}

describe("ClientSubscriptionsService", () => {
  it("refuse une seconde offre tant qu'un abonnement est ouvert", async () => {
    const open = { id: "sub-1", status: "ACTIVE" };
    const { service } = harness([open]);
    await expect(
      service.assign(actor, "client-1", { planId: "plan-premium" }, meta),
    ).rejects.toMatchObject({ code: "SUBSCRIPTION_ALREADY_ACTIVE" });
  });

  it("attribue une offre ACTIVE avec fin calculée depuis validityDays", async () => {
    const { service, created, audits } = harness([]);
    // getForClient retourne null → assign retourne null, on vérifie quand même la création
    await service.assign(actor, "client-1", { planId: "plan-premium" }, meta).catch(() => null);
    expect(created[0]).toMatchObject({
      clientId: "client-1",
      planId: "plan-premium",
      status: "ACTIVE",
    });
    expect((created[0] as { endsAt: Date }).endsAt.getTime()).toBeGreaterThan(
      (created[0] as { startsAt: Date }).startsAt.getTime(),
    );
    expect(audits.some((a) => a.action === "subscription.assigned")).toBe(true);
  });

  it("refuse de changer vers la même offre", async () => {
    const sub = {
      id: "sub-1",
      status: "ACTIVE",
      planId: "plan-premium",
      clientId: "client-1",
      client: { id: "client-1", name: "Client Test" },
      plan: { id: "plan-premium", code: "PREMIUM", name: "Premium" },
    };
    const { service } = harness([sub]);
    await expect(
      service.changePlan(actor, "sub-1", { planId: "plan-premium" }, meta),
    ).rejects.toMatchObject({ code: "SAME_PLAN" });
  });

  it("refuse de suspendre un abonnement déjà expiré", async () => {
    const sub = {
      id: "sub-1",
      status: "EXPIRED",
      planId: "plan-premium",
      clientId: "client-1",
      client: { id: "client-1", name: "Client Test" },
      plan: { id: "plan-premium", code: "PREMIUM", name: "Premium" },
    };
    const { service } = harness([sub]);
    await expect(
      service.setStatus(actor, "sub-1", "suspend", { reason: "test motif" }, meta),
    ).rejects.toMatchObject({ code: "SUBSCRIPTION_STATE" });
  });
});

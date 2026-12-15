import { HttpException, HttpStatus } from "@nestjs/common";
import type { PrismaService } from "../../database/prisma.service";
import type { AuditService } from "../audit/audit.service";
import type { AuthUser } from "../identity/auth.decorators";
import type { NotificationsService } from "../notifications/notifications.service";
import { ClientSubscriptionsService } from "./client-subscriptions.service";

const DAY_MS = 24 * 60 * 60 * 1000;
const CLIENT_ID = "0b6a3c1e-2d4f-4a5b-8c9d-0e1f2a3b4c5d";
const ADMIN: AuthUser = {
  id: "admin-1",
  login: "admin",
  displayName: "Admin HOMNET",
  role: "SUPER_ADMIN",
  clientId: null,
  mustChangePassword: false,
};
const META = { ip: "127.0.0.1", userAgent: "jest", requestId: "request-1" };

function plan(code: string, over: Record<string, unknown> = {}) {
  return {
    id: `plan-${code}`,
    code,
    name: code.charAt(0) + code.slice(1).toLowerCase(),
    isActive: true,
    validityDays: 365,
    maxCameras: 4,
    retentionDays: 7,
    extendedRetentionDays: 0,
    ...over,
  };
}
const STANDARD = plan("STANDARD");
const PREMIUM = plan("PREMIUM", { maxCameras: 10, extendedRetentionDays: 30 });

function subscription(over: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    clientId: CLIENT_ID,
    planId: STANDARD.id,
    plan: STANDARD,
    status: "ACTIVE",
    startsAt: new Date(Date.now() - 100 * DAY_MS),
    endsAt: new Date(Date.now() + 265 * DAY_MS),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
    changes: [],
    ...over,
  };
}

function setup(opts: { sub?: unknown; plans?: unknown[]; cameras?: number; status?: string } = {}) {
  const db = {
    client: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ id: CLIENT_ID, code: "CLI-0002", status: opts.status ?? "ACTIVE" }),
    },
    subscription: {
      findFirst: jest.fn().mockResolvedValue(opts.sub ?? null),
      create: jest.fn().mockResolvedValue({ id: "sub-new" }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    subscriptionChange: { create: jest.fn() },
    plan: {
      findUnique: jest.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(
          ((opts.plans ?? [STANDARD, PREMIUM]) as { id: string }[]).find(
            (p) => p.id === where.id,
          ) ?? null,
        ),
      ),
    },
    camera: { count: jest.fn().mockResolvedValue(opts.cameras ?? 0) },
  };
  const prisma = { ...db, $transaction: jest.fn((fn: (tx: typeof db) => unknown) => fn(db)) };
  const audit = { record: jest.fn() };
  const notifications = { notify: jest.fn() };
  const service = new ClientSubscriptionsService(
    prisma as unknown as PrismaService,
    audit as unknown as AuditService,
    notifications as unknown as NotificationsService,
  );
  return { service, db, audit, notifications };
}

async function expectHttpError(promise: Promise<unknown>, status: HttpStatus, code: string) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(HttpException);
  expect((error as HttpException).getStatus()).toBe(status);
  expect((error as HttpException).getResponse()).toMatchObject({ code });
}

describe("ClientSubscriptionsService.assign", () => {
  it("crée l'abonnement sur la durée de l'offre, historise l'attribution et l'audite", async () => {
    const { service, db, audit } = setup();
    const before = Date.now();

    await service.assign(ADMIN, CLIENT_ID, STANDARD.id, {}, META);

    const data = db.subscription.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ clientId: CLIENT_ID, planId: STANDARD.id, status: "ACTIVE" });
    expect(data.endsAt.getTime() - data.startsAt.getTime()).toBe(365 * DAY_MS);
    expect(data.startsAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.changes.create).toMatchObject({ fromPlanId: null, toPlanId: STANDARD.id });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "subscription.assigned", clientId: CLIENT_ID }),
      expect.anything(),
    );
  });

  it("offre sans durée (sur devis) : abonnement sans échéance", async () => {
    const entreprise = plan("ENTREPRISE", { validityDays: null, maxCameras: null });
    const { service, db } = setup({ plans: [entreprise] });

    await service.assign(ADMIN, CLIENT_ID, entreprise.id, {}, META);

    expect(db.subscription.create.mock.calls[0][0].data.endsAt).toBeNull();
  });

  it("refuse (409) si le client a déjà un abonnement", async () => {
    const { service, db } = setup({ sub: subscription() });
    await expectHttpError(
      service.assign(ADMIN, CLIENT_ID, PREMIUM.id, {}, META),
      HttpStatus.CONFLICT,
      "SUBSCRIPTION_EXISTS",
    );
    expect(db.subscription.create).not.toHaveBeenCalled();
  });

  it("refuse (422) une offre inactive ou inconnue", async () => {
    const retired = plan("ANCIENNE", { isActive: false });
    const { service } = setup({ plans: [retired] });
    await expectHttpError(
      service.assign(ADMIN, CLIENT_ID, retired.id, {}, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PLAN_UNAVAILABLE",
    );
    await expectHttpError(
      service.assign(ADMIN, CLIENT_ID, "plan-inconnue", {}, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PLAN_UNAVAILABLE",
    );
  });

  it("refuse (422) un client en résiliation", async () => {
    const { service } = setup({ status: "TERMINATING" });
    await expectHttpError(
      service.assign(ADMIN, CLIENT_ID, STANDARD.id, {}, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "CLIENT_TERMINATION",
    );
  });
});

describe("ClientSubscriptionsService.renew", () => {
  it("avant l'échéance : prolonge la même offre à partir de l'échéance actuelle", async () => {
    const sub = subscription();
    const { service, db, audit } = setup({ sub });

    await service.renew(ADMIN, CLIENT_ID, STANDARD.id, {}, META);

    const update = db.subscription.updateMany.mock.calls[0][0];
    expect(update.where).toEqual({ id: sub.id, updatedAt: sub.updatedAt });
    expect(update.data.startsAt).toBe(sub.startsAt);
    expect(update.data.endsAt.getTime()).toBe(sub.endsAt.getTime() + 365 * DAY_MS);
    expect(db.subscriptionChange.create.mock.calls[0][0].data).toMatchObject({
      fromPlanId: STANDARD.id,
      toPlanId: STANDARD.id,
      effectiveAt: sub.endsAt,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "subscription.renewed" }),
      expect.anything(),
    );
  });

  it("avant l'échéance : refuse (422) une autre offre", async () => {
    const { service } = setup({ sub: subscription() });
    await expectHttpError(
      service.renew(ADMIN, CLIENT_ID, PREMIUM.id, {}, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "SUBSCRIPTION_RENEW_SAME_PLAN",
    );
  });

  it("après l'échéance : nouvelle période dès maintenant, avec une autre offre", async () => {
    const sub = subscription({ endsAt: new Date(Date.now() - 2 * DAY_MS) });
    const { service, db } = setup({ sub });
    const before = Date.now();

    await service.renew(ADMIN, CLIENT_ID, PREMIUM.id, {}, META);

    const data = db.subscription.updateMany.mock.calls[0][0].data;
    expect(data).toMatchObject({ planId: PREMIUM.id, status: "ACTIVE", graceEndsAt: null });
    expect(data.startsAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.endsAt.getTime() - data.startsAt.getTime()).toBe(365 * DAY_MS);
    expect(db.subscriptionChange.create.mock.calls[0][0].data).toMatchObject({
      fromPlanId: STANDARD.id,
      toPlanId: PREMIUM.id,
    });
  });

  it("statut expiré : renouvellement possible même si l'échéance n'est pas renseignée", async () => {
    const sub = subscription({ status: "EXPIRED", endsAt: null });
    const { service, db } = setup({ sub });
    await service.renew(ADMIN, CLIENT_ID, STANDARD.id, {}, META);
    expect(db.subscription.updateMany).toHaveBeenCalled();
  });

  it("refuse (409) de renouveler un abonnement sans échéance en cours", async () => {
    const { service } = setup({ sub: subscription({ endsAt: null }) });
    await expectHttpError(
      service.renew(ADMIN, CLIENT_ID, STANDARD.id, {}, META),
      HttpStatus.CONFLICT,
      "SUBSCRIPTION_NOT_RENEWABLE",
    );
  });

  it("refuse (404) sans abonnement", async () => {
    const { service } = setup();
    await expectHttpError(
      service.renew(ADMIN, CLIENT_ID, STANDARD.id, {}, META),
      HttpStatus.NOT_FOUND,
      "SUBSCRIPTION_NOT_FOUND",
    );
  });

  it("refuse (409) si l'abonnement a été modifié entre-temps", async () => {
    const { service, db } = setup({ sub: subscription() });
    db.subscription.updateMany.mockResolvedValue({ count: 0 });
    await expectHttpError(
      service.renew(ADMIN, CLIENT_ID, STANDARD.id, {}, META),
      HttpStatus.CONFLICT,
      "SUBSCRIPTION_CONFLICT",
    );
    expect(db.subscriptionChange.create).not.toHaveBeenCalled();
  });
});

describe("ClientSubscriptionsService.change", () => {
  it("change d'offre immédiatement, garde l'échéance, historise le motif et informe le client", async () => {
    const sub = subscription({ plan: PREMIUM, planId: PREMIUM.id });
    const { service, db, audit, notifications } = setup({ sub, cameras: 2 });

    await service.change(ADMIN, CLIENT_ID, STANDARD.id, "Demande du client", undefined, META);

    expect(db.subscription.updateMany.mock.calls[0][0].data).toEqual({ planId: STANDARD.id });
    expect(db.subscriptionChange.create.mock.calls[0][0].data).toMatchObject({
      fromPlanId: PREMIUM.id,
      toPlanId: STANDARD.id,
      reason: "Demande du client",
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: "subscription.changed" }),
      expect.anything(),
    );
    expect(notifications.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "subscription.changed",
        clientId: CLIENT_ID,
        payload: expect.objectContaining({
          retentionNotice: "La durée de conservation de vos images passe de 37 à 7 jours.",
        }),
      }),
    );
  });

  it("refuse (422) si les caméras du client dépassent la limite de la nouvelle offre", async () => {
    const sub = subscription({ plan: PREMIUM, planId: PREMIUM.id });
    const { service, db } = setup({ sub, cameras: 6 });
    await expectHttpError(
      service.change(ADMIN, CLIENT_ID, STANDARD.id, "Demande du client", undefined, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "PLAN_CAMERA_LIMIT",
    );
    expect(db.subscription.updateMany).not.toHaveBeenCalled();
  });

  it("refuse (422) après l'échéance : il faut renouveler", async () => {
    const { service } = setup({ sub: subscription({ endsAt: new Date(Date.now() - DAY_MS) }) });
    await expectHttpError(
      service.change(ADMIN, CLIENT_ID, PREMIUM.id, "Montée en gamme", undefined, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "SUBSCRIPTION_ENDED",
    );
  });

  it("refuse (422) la même offre", async () => {
    const { service } = setup({ sub: subscription() });
    await expectHttpError(
      service.change(ADMIN, CLIENT_ID, STANDARD.id, "Rien", undefined, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "SUBSCRIPTION_SAME_PLAN",
    );
  });
});

describe("Conditions de la période (date de début, durée, montant)", () => {
  const doualaDay = (offsetDays: number) =>
    new Date(Date.now() + 60 * 60 * 1000 + offsetDays * DAY_MS).toISOString().slice(0, 10);

  it("attribution : date de début, durée et montant choisis sont enregistrés et historisés", async () => {
    const { service, db, audit } = setup();
    const startsOn = doualaDay(-10);

    await service.assign(
      ADMIN,
      CLIENT_ID,
      STANDARD.id,
      { startsOn, durationDays: 180, priceAmount: 150000 },
      META,
    );

    const data = db.subscription.create.mock.calls[0][0].data;
    // Minuit à Douala (UTC+1) du jour choisi.
    expect(data.startsAt.getTime()).toBe(new Date(`${startsOn}T00:00:00.000Z`).getTime() - 3600000);
    expect(data.endsAt.getTime() - data.startsAt.getTime()).toBe(180 * DAY_MS);
    expect(data.priceAmount).toBe(150000);
    expect(data.changes.create).toMatchObject({
      effectiveAt: data.startsAt,
      periodEndsAt: data.endsAt,
      priceAmount: 150000,
    });
    expect(audit.record.mock.calls[0][0].metadata).toMatchObject({ priceAmount: 150000 });
  });

  it("attribution : début aujourd'hui = maintenant ; durée null = sans échéance", async () => {
    const { service, db } = setup();
    const before = Date.now();
    await service.assign(
      ADMIN,
      CLIENT_ID,
      STANDARD.id,
      { startsOn: doualaDay(0), durationDays: null },
      META,
    );
    const data = db.subscription.create.mock.calls[0][0].data;
    expect(data.startsAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.endsAt).toBeNull();
    expect(data.priceAmount).toBeNull();
  });

  it.each([
    ["date inexistante", { startsOn: "2026-02-30" }, "SUBSCRIPTION_START_INVALID"],
    ["début à plus d'un an", { startsOn: doualaDay(400) }, "SUBSCRIPTION_START_RANGE"],
    [
      "période déjà terminée",
      { startsOn: doualaDay(-40), durationDays: 30 },
      "SUBSCRIPTION_PERIOD_PAST",
    ],
  ])("attribution : refuse (422) %s", async (_label, terms, code) => {
    const { service, db } = setup();
    await expectHttpError(
      service.assign(ADMIN, CLIENT_ID, STANDARD.id, terms, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      code,
    );
    expect(db.subscription.create).not.toHaveBeenCalled();
  });

  it("renouvellement avant l'échéance : durée et montant choisis, début imposé", async () => {
    const sub = subscription({ priceAmount: 100000 });
    const { service, db } = setup({ sub });

    await service.renew(
      ADMIN,
      CLIENT_ID,
      STANDARD.id,
      { durationDays: 90, priceAmount: 120000 },
      META,
    );

    const data = db.subscription.updateMany.mock.calls[0][0].data;
    expect(data.endsAt.getTime()).toBe(sub.endsAt.getTime() + 90 * DAY_MS);
    expect(data.priceAmount).toBe(120000);
    expect(db.subscriptionChange.create.mock.calls[0][0].data).toMatchObject({
      periodEndsAt: data.endsAt,
      priceAmount: 120000,
    });
  });

  it("renouvellement avant l'échéance : refuse (422) une date de début", async () => {
    const { service } = setup({ sub: subscription() });
    await expectHttpError(
      service.renew(ADMIN, CLIENT_ID, STANDARD.id, { startsOn: doualaDay(0) }, META),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "SUBSCRIPTION_START_FIXED",
    );
  });

  it("renouvellement sans montant : même offre = montant repris ; autre offre = non renseigné", async () => {
    const same = setup({ sub: subscription({ priceAmount: 100000 }) });
    await same.service.renew(ADMIN, CLIENT_ID, STANDARD.id, {}, META);
    expect(same.db.subscription.updateMany.mock.calls[0][0].data.priceAmount).toBe(100000);

    const other = setup({
      sub: subscription({ priceAmount: 100000, endsAt: new Date(Date.now() - DAY_MS) }),
    });
    await other.service.renew(ADMIN, CLIENT_ID, PREMIUM.id, { startsOn: doualaDay(0) }, META);
    expect(other.db.subscription.updateMany.mock.calls[0][0].data.priceAmount).toBeNull();
  });

  it("changement d'offre : montant inchangé si absent, remplacé sinon", async () => {
    const kept = setup({ sub: subscription({ priceAmount: 100000 }) });
    await kept.service.change(ADMIN, CLIENT_ID, PREMIUM.id, "Montée en gamme", undefined, META);
    expect(kept.db.subscription.updateMany.mock.calls[0][0].data.priceAmount).toBe(100000);

    const replaced = setup({ sub: subscription({ priceAmount: 100000 }) });
    await replaced.service.change(ADMIN, CLIENT_ID, PREMIUM.id, "Montée en gamme", 250000, META);
    expect(replaced.db.subscription.updateMany.mock.calls[0][0].data.priceAmount).toBe(250000);
    expect(replaced.db.subscriptionChange.create.mock.calls[0][0].data.priceAmount).toBe(250000);
  });
});

import type TestAgent from "supertest/lib/agent";
import { EvidenceProtectionService } from "../src/modules/admin/evidence-protection.service";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const DAY_MS = 86_400_000;

/**
 * Protection des preuves côté HOMNET (CON-06, cahier des charges §12.3, décision PC-8) :
 * validation avec durée et paiement, renouvellement à la demande du client, levée motivée,
 * fin automatique à échéance ; chaque décision est tracée et notifiée.
 */
describe("Protection des preuves côté HOMNET (e2e)", () => {
  let ctx: TestContext;
  let admin: TestAgent;
  let support: TestAgent;
  let owner: TestAgent;
  let clientId: string;
  let cameraId: string;

  const url = (id: string, action: string) => `/api/v1/admin/requests/evidence/${id}/${action}`;

  async function protection(
    data: Partial<{
      status: "REQUESTED" | "ACTIVE";
      protectedUntil: Date;
      renewalRequested: boolean;
    }> = {},
  ) {
    return ctx.prisma.evidenceProtection.create({
      data: {
        clientId,
        cameraId,
        periodStart: new Date(Date.now() - 2 * 3_600_000),
        periodEnd: new Date(Date.now() - 3_600_000),
        reason: "Vol sur le chantier",
        ...data,
      },
    });
  }

  const audits = (id: string) =>
    ctx.prisma.auditLog.findMany({ where: { entityId: id }, orderBy: { occurredAt: "asc" } });
  const notes = (event: string) => ctx.prisma.notification.count({ where: { clientId, event } });

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = `preuves-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Chantier Preuves SARL",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientId = client.id;
    cameraId = (
      await ctx.prisma.camera.create({
        data: {
          clientId,
          name: "Portail nord",
          serialNumber: `SN-${uid()}`,
          manufacturer: "HIKVISION",
          status: "ACTIVE",
        },
      })
    ).id;
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
    const s = await createUser(ctx.prisma, "SUPPORT");
    support = await signIn(ctx, s.login, s.password, s.phone);
    const c = await createUser(ctx.prisma, "CLIENT", { clientId });
    owner = await signIn(ctx, c.login, c.password, c.phone);
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("validation sans paiement : protection provisoire, puis paiement enregistré", async () => {
    const p = await protection();

    // Durée obligatoire et bornée ; le support n'a pas le droit de décider.
    await admin.post(url(p.id, "validate")).send({}).expect(400);
    await admin.post(url(p.id, "validate")).send({ durationDays: 0 }).expect(400);
    await support.post(url(p.id, "validate")).send({ durationDays: 30 }).expect(403);

    const before = Date.now();
    await admin.post(url(p.id, "validate")).send({ durationDays: 30, paid: false }).expect(200);
    const row = await ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.status).toBe("ACTIVE");
    expect(row.isPaid).toBe(false);
    expect(row.validatedById).not.toBeNull();
    const until = row.protectedUntil!.getTime();
    expect(until).toBeGreaterThanOrEqual(before + 30 * DAY_MS);
    expect(until).toBeLessThanOrEqual(Date.now() + 30 * DAY_MS);
    expect(await notes("evidence.validated")).toBeGreaterThan(0);

    // Deuxième décision sur la même demande : refusée.
    const again = await admin.post(url(p.id, "validate")).send({ durationDays: 10 }).expect(422);
    expect(again.body.code).toBe("EVIDENCE_NOT_PENDING");

    // Le client voit la protection active, provisoire faute de paiement.
    const portal = await owner.get("/api/v1/portal/protections").expect(200);
    expect(portal.body.find((x: { id: string }) => x.id === p.id)).toMatchObject({
      status: "active",
      paymentPending: true,
      activeUntil: row.protectedUntil!.toISOString(),
    });

    await admin.post(url(p.id, "paid")).expect(200);
    await admin.post(url(p.id, "paid")).expect(422);
    const paid = await ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: p.id } });
    expect(paid.isPaid).toBe(true);

    expect((await audits(p.id)).map((x) => x.action)).toEqual([
      "evidence.validated",
      "evidence.paid",
    ]);
  });

  it("renouvellement demandé par le client : à traiter, accepté avec une nouvelle durée", async () => {
    const until = new Date(Date.now() + 5 * DAY_MS);
    const p = await protection({ status: "ACTIVE", protectedUntil: until });

    // Sans demande du client, rien à décider.
    const none = await admin
      .post(url(p.id, "renewal/approve"))
      .send({ durationDays: 30 })
      .expect(422);
    expect(none.body.code).toBe("EVIDENCE_NO_RENEWAL");

    await owner.post(`/api/v1/portal/protections/${p.id}/renew`).expect(200);
    expect(await notes("evidence.renewal_requested")).toBeGreaterThan(0);

    const pending = await admin.get("/api/v1/admin/requests?tab=pending&kind=EVIDENCE&limit=100");
    expect(pending.status).toBe(200);
    const item = pending.body.items.find((x: { id: string }) => x.id === p.id);
    expect(item.evidence).toMatchObject({ renewalRequested: true, renewalCount: 0 });

    await admin.post(url(p.id, "renewal/approve")).send({ durationDays: 30 }).expect(200);
    const row = await ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: p.id } });
    // La prolongation part de la fin actuelle : aucun jour perdu.
    expect(row.protectedUntil!.getTime()).toBe(until.getTime() + 30 * DAY_MS);
    expect(row).toMatchObject({ renewalRequested: false, renewalCount: 1, status: "ACTIVE" });
    expect(await notes("evidence.renewed")).toBeGreaterThan(0);

    const ongoing = await admin.get("/api/v1/admin/requests?tab=ongoing&kind=EVIDENCE&limit=100");
    expect(ongoing.body.items.some((x: { id: string }) => x.id === p.id)).toBe(true);
  });

  it("refus du renouvellement : motif obligatoire, protection inchangée", async () => {
    const until = new Date(Date.now() + 3 * DAY_MS);
    const p = await protection({ status: "ACTIVE", protectedUntil: until, renewalRequested: true });

    await admin.post(url(p.id, "renewal/reject")).send({ reason: "" }).expect(400);
    await admin.post(url(p.id, "renewal/reject")).send({ reason: "Dossier clos" }).expect(200);
    const row = await ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ status: "ACTIVE", renewalRequested: false, renewalCount: 0 });
    expect(row.protectedUntil!.getTime()).toBe(until.getTime());
    const audit = (await audits(p.id)).at(-1)!;
    expect(audit).toMatchObject({ action: "evidence.renewal_rejected", reason: "Dossier clos" });
  });

  it("levée motivée par une personne habilitée : la période n'est plus protégée", async () => {
    const p = await protection({ status: "ACTIVE", protectedUntil: new Date(Date.now() + DAY_MS) });

    await support.post(url(p.id, "lift")).send({ reason: "Impayé" }).expect(403);
    await admin.post(url(p.id, "lift")).send({}).expect(400);
    await admin.post(url(p.id, "lift")).send({ reason: "Paiement non reçu" }).expect(200);

    const row = await ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ status: "LIFTED", liftReason: "Paiement non reçu" });
    expect(row.liftedAt).not.toBeNull();
    expect(await notes("evidence.ended")).toBeGreaterThan(0);
    const again = await admin.post(url(p.id, "lift")).send({ reason: "Encore" }).expect(422);
    expect(again.body.code).toBe("EVIDENCE_NOT_ACTIVE");

    const portal = await owner.get("/api/v1/portal/protections").expect(200);
    expect(portal.body.find((x: { id: string }) => x.id === p.id).status).toBe("ended");
  });

  it("rejet d'une demande : motif obligatoire", async () => {
    const p = await protection();
    await admin.post(url(p.id, "reject")).send({}).expect(400);
    await admin.post(url(p.id, "reject")).send({ reason: "Période hors conservation" }).expect(200);
    const row = await ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: p.id } });
    expect(row).toMatchObject({ status: "REJECTED", liftReason: "Période hors conservation" });
  });

  it("fin automatique à échéance, une seule fois, tracée par le système", async () => {
    const due = await protection({
      status: "ACTIVE",
      protectedUntil: new Date(Date.now() - 60_000),
    });
    const later = await protection({
      status: "ACTIVE",
      protectedUntil: new Date(Date.now() + DAY_MS),
    });
    const service = ctx.app.get(EvidenceProtectionService);

    expect(await service.expireDue()).toBeGreaterThanOrEqual(1);
    await service.expireDue();

    const [a, b] = await Promise.all([
      ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: due.id } }),
      ctx.prisma.evidenceProtection.findUniqueOrThrow({ where: { id: later.id } }),
    ]);
    expect(a.status).toBe("EXPIRED");
    expect(b.status).toBe("ACTIVE");
    const trail = await audits(due.id);
    expect(trail.map((x) => [x.action, x.actorLabel])).toEqual([["evidence.expired", "Système"]]);
  });
});

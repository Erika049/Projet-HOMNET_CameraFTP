import type TestAgent from "supertest/lib/agent";
import { ClientLifecycleHooks } from "../src/modules/clients/client-lifecycle.hooks";
import { ClientsService } from "../src/modules/clients/clients.service";
import { SubscriptionLifecycleService } from "../src/modules/subscriptions/subscription-lifecycle.service";
import {
  createTestApp,
  createUser,
  lastCode,
  lastLink,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

/**
 * Comptes clients, cycle de vie, isolation et récupération de compte.
 * Critères de recette : REC-001, REC-002, REC-012, REC-022, REC-023, REC-025 ; PC-9.
 */
describe("Clients et comptes (e2e)", () => {
  let ctx: TestContext;
  let admin: TestAgent;
  const hookCalls: string[] = [];
  /** Offres propres au test : 2 caméras / 365 jours et 10 caméras / 365 jours. */
  let smallPlanId: string;
  let largePlanId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    ctx.app.get(ClientLifecycleHooks).register({
      name: "cameras-test",
      onClientDisabled: async (id) => void hookCalls.push(`disabled:${id}`),
      onClientReactivated: async (id) => void hookCalls.push(`reactivated:${id}`),
      onClientTerminated: async (id) => void hookCalls.push(`terminated:${id}`),
    });
    const suffix = uid().toUpperCase();
    const small = await ctx.prisma.plan.create({
      data: {
        code: `E2E-S-${suffix}`,
        name: `Petite ${suffix}`,
        maxCameras: 2,
        retentionDays: 7,
        extendedRetentionDays: 30,
        validityDays: 365,
        supportChannels: ["EMAIL"],
      },
    });
    const large = await ctx.prisma.plan.create({
      data: {
        code: `E2E-L-${suffix}`,
        name: `Grande ${suffix}`,
        maxCameras: 10,
        retentionDays: 7,
        extendedRetentionDays: 0,
        validityDays: 365,
        supportChannels: ["EMAIL"],
      },
    });
    smallPlanId = small.id;
    largePlanId = large.id;
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
  });

  afterAll(async () => {
    await ctx.close();
  });

  /** Crée un client par l'API et active son compte avec le lien reçu sur WhatsApp. */
  async function createActiveClient(password = "Client123!") {
    const login = `client-${uid()}`;
    const phone = uniquePhone();
    const created = await admin
      .post("/api/v1/admin/clients")
      .send({
        companyName: `Société ${login}`,
        contactName: "Awa Kamga",
        email: `${login}@example.cm`,
        phone,
        login,
        planId: smallPlanId,
      })
      .expect(201);
    const token = lastLink(ctx, phone);
    await ctx
      .http()
      .post("/api/v1/auth/password/reset")
      .send({ token, newPassword: password })
      .expect(200);
    return { id: created.body.id as string, login, phone, password, body: created.body };
  }

  it("REC-001 : création d'un client actif, avec son espace isolé et son lien d'activation", async () => {
    const login = `hotel-${uid()}`;
    const phone = uniquePhone();
    const res = await admin
      .post("/api/v1/admin/clients")
      .send({
        companyName: "Hôtel La Falaise",
        contactName: "Marie Ewane",
        email: `${login}@lafalaise.cm`,
        phone: "+237 6" + phone.slice(5),
        login,
        planId: smallPlanId,
      })
      .expect(201);

    expect(res.body).toMatchObject({
      status: "ACTIVE",
      login,
      storagePrefix: `clients/${login}/`,
      phone,
    });
    expect(res.body.code).toMatch(/^CLI-\d{4}$/);
    expect(res.body.activation).toMatchObject({ sentByWhatsApp: true });
    expect(res.body.account).toMatchObject({ login, activationPending: true });
    // Offre attribuée dans la même opération, sur la durée de l'offre, et historisée.
    expect(res.body.subscription).toMatchObject({
      planId: smallPlanId,
      status: "ACTIVE",
      ended: false,
      history: [expect.objectContaining({ kind: "ASSIGNED", fromPlanName: null })],
    });
    const days =
      (new Date(res.body.subscription.endsAt).getTime() -
        new Date(res.body.subscription.startsAt).getTime()) /
      86_400_000;
    expect(Math.round(days)).toBe(365);

    // Le lien d'activation n'est jamais historisé en clair.
    const stored = await ctx.prisma.notification.findMany({
      where: { clientId: res.body.id, event: "account.created" },
    });
    expect(stored.length).toBe(2);
    expect(
      stored.every((n) => n.body.includes("[lien masqué]") && !n.body.includes("token=")),
    ).toBe(true);

    // Avant activation, aucun mot de passe ne permet de se connecter.
    await ctx.http().post("/api/v1/auth/login").send({ login, password: "Client123!" }).expect(401);
  });

  it("REC-002 : un login déjà utilisé est refusé", async () => {
    const { login } = await createActiveClient();
    const res = await admin
      .post("/api/v1/admin/clients")
      .send({
        companyName: "Doublon SARL",
        email: "doublon@example.cm",
        phone: uniquePhone(),
        login,
        planId: smallPlanId,
      })
      .expect(409);
    expect(res.body.code).toBe("LOGIN_TAKEN");
    const staffLogin = (await createUser(ctx.prisma, "SUPPORT")).login;
    await admin
      .post("/api/v1/admin/clients")
      .send({
        companyName: "Doublon SARL",
        email: "d2@example.cm",
        phone: uniquePhone(),
        login: staffLogin,
        planId: smallPlanId,
      })
      .expect(409);
  });

  it("valide les champs avec les schémas partagés", async () => {
    const res = await admin
      .post("/api/v1/admin/clients")
      .send({ companyName: "X SARL", email: "pas-un-mail", phone: "699123456", login: "ab" })
      .expect(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    const fields = res.body.details.fields.map((f: { field: string }) => f.field);
    expect(fields).toEqual(expect.arrayContaining(["email", "phone", "login", "planId"]));
  });

  it("le client activé se connecte avec OTP et voit son compte", async () => {
    const client = await createActiveClient();
    const agent = await signIn(ctx, client.login, client.password, client.phone);
    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body).toMatchObject({
      role: "CLIENT",
      clientId: client.id,
      permissions: ["portal.access"],
    });
    const account = await agent.get("/api/v1/account").expect(200);
    expect(account.body).toMatchObject({ status: "ACTIVE", login: client.login });
  });

  it("REC-012 / IAM-01 : un client n'accède à aucune route d'administration ni aux données d'un autre", async () => {
    const a = await createActiveClient();
    const b = await createActiveClient();
    const agentA = await signIn(ctx, a.login, a.password, a.phone);

    await agentA.get("/api/v1/admin/clients").expect(403);
    await agentA.get(`/api/v1/admin/clients/${b.id}`).expect(403);
    await agentA.get("/api/v1/admin/audit").expect(403);
    await agentA.post(`/api/v1/admin/clients/${b.id}/disable`).send({ reason: "test" }).expect(403);
    await agentA.get("/api/v1/admin/staff").expect(403);
    // Son propre compte uniquement.
    const own = await agentA.get("/api/v1/account").expect(200);
    expect(own.body.login).toBe(a.login);
  });

  it("IAM-01 : le support consulte mais ne crée ni ne désactive de client", async () => {
    const support = await createUser(ctx.prisma, "SUPPORT");
    const agent = await signIn(ctx, support.login, support.password, support.phone);
    const client = await createActiveClient();
    await agent.get(`/api/v1/admin/clients/${client.id}`).expect(200);
    await agent
      .post("/api/v1/admin/clients")
      .send({
        companyName: "Y SARL",
        email: "y@example.cm",
        phone: uniquePhone(),
        login: `y-${uid()}`,
        planId: smallPlanId,
      })
      .expect(403);
    await agent
      .post(`/api/v1/admin/clients/${client.id}/disable`)
      .send({ reason: "test" })
      .expect(403);
    await agent.get("/api/v1/admin/staff").expect(403);
  });

  it("REC-022 : la désactivation coupe immédiatement la session et bloque les transferts", async () => {
    const client = await createActiveClient();
    const agent = await signIn(ctx, client.login, client.password, client.phone);
    await agent.get("/api/v1/account").expect(200);

    const res = await admin
      .post(`/api/v1/admin/clients/${client.id}/disable`)
      .send({ reason: "Impayé" })
      .expect(200);
    expect(res.body).toMatchObject({
      status: "DEACTIVATED",
      disabledReason: "Impayé",
      warnings: [],
    });
    expect(hookCalls).toContain(`disabled:${client.id}`);

    // Jeton d'accès encore valide en durée, mais refusé : l'accès est retiré tout de suite.
    const denied = await agent.get("/api/v1/account").expect(401);
    expect(denied.body.code).toBe("SESSION_REVOKED");
    await agent.post("/api/v1/auth/refresh").expect(401);
    const login = await ctx
      .http()
      .post("/api/v1/auth/login")
      .send({ login: client.login, password: client.password })
      .expect(403);
    expect(login.body.code).toBe("ACCOUNT_DISABLED");
  });

  it("REC-023 : la réactivation rétablit l'accès sans perte de données", async () => {
    const client = await createActiveClient();
    const before = await ctx.prisma.notification.count({ where: { clientId: client.id } });
    await admin
      .post(`/api/v1/admin/clients/${client.id}/disable`)
      .send({ reason: "Contrôle" })
      .expect(200);
    const res = await admin.post(`/api/v1/admin/clients/${client.id}/reactivate`).expect(200);
    expect(res.body.status).toBe("ACTIVE");
    expect(hookCalls).toContain(`reactivated:${client.id}`);
    expect(await ctx.prisma.notification.count({ where: { clientId: client.id } })).toBeGreaterThan(
      before,
    );
    await signIn(ctx, client.login, client.password, client.phone);
  });

  it("IAM-06 : mot de passe oublié par code de 10 minutes, sessions fermées ensuite", async () => {
    const client = await createActiveClient();
    const other = await signIn(ctx, client.login, client.password, client.phone);
    const agent = ctx.http();
    const forgot = await agent
      .post("/api/v1/auth/password/forgot")
      .send({ identifier: client.login, channel: "WHATSAPP" })
      .expect(200);
    const ttl = new Date(forgot.body.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(590_000);
    expect(ttl).toBeLessThanOrEqual(600_000);

    const wrong = await agent
      .post("/api/v1/auth/password/forgot/verify")
      .send({ challengeId: forgot.body.challengeId, code: "000000" });
    expect(wrong.status).toBe(lastCode(ctx, client.phone) === "000000" ? 200 : 401);
    const verified = await agent
      .post("/api/v1/auth/password/forgot/verify")
      .send({ challengeId: forgot.body.challengeId, code: lastCode(ctx, client.phone) })
      .expect(200);

    const weak = await agent
      .post("/api/v1/auth/password/reset")
      .send({ token: verified.body.token, newPassword: "faible" })
      .expect(400);
    expect(weak.body.message).toMatch(/majuscule/);
    const done = await agent
      .post("/api/v1/auth/password/reset")
      .send({ token: verified.body.token, newPassword: "Nouveau9#" })
      .expect(200);
    expect(done.body).toMatchObject({ login: client.login, sessionsClosed: 1 });

    await other.get("/api/v1/account").expect(401);
    await agent
      .post("/api/v1/auth/password/reset")
      .send({ token: verified.body.token, newPassword: "Encore9#x" })
      .expect(401);
    await signIn(ctx, client.login, "Nouveau9#", client.phone);
  });

  it("mot de passe oublié : réponse identique pour un compte inconnu (pas d'énumération)", async () => {
    const res = await ctx
      .http()
      .post("/api/v1/auth/password/forgot")
      .send({ identifier: "personne-inconnue" })
      .expect(200);
    expect(Object.keys(res.body).sort()).toEqual([
      "attemptsRemaining",
      "challengeId",
      "channel",
      "expiresAt",
      "fellBackToSms",
      "maskedPhone",
      "resendAvailableAt",
    ]);
    await ctx
      .http()
      .post("/api/v1/auth/password/forgot/verify")
      .send({ challengeId: res.body.challengeId, code: "123456" })
      .expect(401);
  });

  it("IAM-06 : réinitialisation HOMNET par lien de 30 minutes, avec nouveau numéro", async () => {
    const client = await createActiveClient();
    const session = await signIn(ctx, client.login, client.password, client.phone);
    const newPhone = uniquePhone();
    const res = await admin
      .post(`/api/v1/admin/clients/${client.id}/password-reset`)
      .send({ method: "LINK", reason: "Téléphone perdu ou volé", identityVerified: true, newPhone })
      .expect(200);

    expect(res.body).toMatchObject({
      method: "LINK",
      login: client.login,
      sentByWhatsApp: newPhone,
      temporaryPassword: null,
      sessionsClosed: 1,
    });
    expect(res.body.auditReference).toMatch(/^AUD-\d{4}-\d{5}$/);
    const ttl = new Date(res.body.expiresAt).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(29 * 60_000);
    expect(ttl).toBeLessThanOrEqual(30 * 60_000);

    await session.get("/api/v1/account").expect(401);
    // L'ancien mot de passe est désactivé.
    await ctx
      .http()
      .post("/api/v1/auth/login")
      .send({ login: client.login, password: client.password })
      .expect(401);

    const token = lastLink(ctx, newPhone);
    const info = await ctx
      .http()
      .get(`/api/v1/auth/password/reset?token=${encodeURIComponent(token)}`)
      .expect(200);
    expect(info.body).toMatchObject({ valid: true, kind: "ADMIN_LINK", login: client.login });
    await ctx
      .http()
      .post("/api/v1/auth/password/reset")
      .send({ token, newPassword: "Lien30min!" })
      .expect(200);
    await signIn(ctx, client.login, "Lien30min!", newPhone);

    const detail = await admin.get(`/api/v1/admin/clients/${client.id}`).expect(200);
    expect(detail.body.phone).toBe(newPhone);
  });

  it("IAM-06 : l'identité doit être vérifiée avant une réinitialisation", async () => {
    const client = await createActiveClient();
    const res = await admin
      .post(`/api/v1/admin/clients/${client.id}/password-reset`)
      .send({ method: "LINK", reason: "Autre", identityVerified: false })
      .expect(400);
    expect(res.body.message).toMatch(/identité/);
  });

  it("IAM-06 : le mot de passe temporaire doit être changé à la première connexion", async () => {
    const client = await createActiveClient();
    const res = await admin
      .post(`/api/v1/admin/clients/${client.id}/password-reset`)
      .send({ method: "TEMPORARY_PASSWORD", reason: "Mot de passe oublié", identityVerified: true })
      .expect(200);
    const temp: string = res.body.temporaryPassword;
    expect(temp).toMatch(/^Tmp-\w{4}-\w{4}-\w{2}$/);
    expect(res.body.expiresAt).toBeNull();

    const agent = await signIn(ctx, client.login, temp, client.phone);
    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body.mustChangePassword).toBe(true);
    const blocked = await agent.get("/api/v1/account").expect(403);
    expect(blocked.body.code).toBe("PASSWORD_CHANGE_REQUIRED");

    await agent
      .post("/api/v1/auth/password/change")
      .send({ currentPassword: temp, newPassword: "Definitif7?" })
      .expect(200);
    await agent.get("/api/v1/account").expect(200);
    const stored = await ctx.prisma.passwordResetToken.count({
      where: { user: { login: client.login }, method: "ADMIN_LINK" },
    });
    expect(stored).toBe(0);
  });

  it("REC-025 : les actions sensibles sont retrouvables dans le journal d'audit, qui est inaltérable", async () => {
    const client = await createActiveClient();
    await admin
      .post(`/api/v1/admin/clients/${client.id}/disable`)
      .send({ reason: "Audit" })
      .expect(200);
    const res = await admin.get(`/api/v1/admin/audit?clientId=${client.id}&limit=50`).expect(200);
    const actions = res.body.items.map((e: { action: string }) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining(["client.created", "auth.password.reset", "client.disabled"]),
    );
    const disabled = res.body.items.find((e: { action: string }) => e.action === "client.disabled");
    expect(disabled).toMatchObject({
      actionLabel: "Désactivation de client",
      category: "SECURITY",
      reason: "Audit",
    });

    await expect(
      ctx.prisma.auditLog.updateMany({
        where: { clientId: client.id },
        data: { reason: "falsifié" },
      }),
    ).rejects.toThrow(/append-only/);
    await expect(
      ctx.prisma.auditLog.deleteMany({ where: { clientId: client.id } }),
    ).rejects.toThrow(/append-only/);

    const csv = await admin.get(`/api/v1/admin/audit/export.csv?clientId=${client.id}`).expect(200);
    expect(csv.headers["content-type"]).toMatch(/text\/csv/);
    expect(csv.text).toContain("Désactivation de client");
  });

  it("ABO-04 : résiliation, 30 jours d'accès, annulation par le client, puis fermeture et fenêtre d'export", async () => {
    const client = await createActiveClient();
    const agent = await signIn(ctx, client.login, client.password, client.phone);

    const requested = await agent
      .post("/api/v1/account/termination")
      .send({ reason: "Fin de chantier" })
      .expect(200);
    expect(requested.body).toMatchObject({ status: "TERMINATING", canCancelTermination: true });
    const accessDays = (new Date(requested.body.accessEndsAt).getTime() - Date.now()) / 86_400_000;
    expect(Math.round(accessDays)).toBe(30);

    // Pendant les 30 jours, le client garde l'accès et peut annuler seul.
    const cancelled = await agent.post("/api/v1/account/termination/cancel").expect(200);
    expect(cancelled.body.status).toBe("ACTIVE");

    await admin
      .post(`/api/v1/admin/clients/${client.id}/termination`)
      .send({ reason: "Demande écrite" })
      .expect(200);
    const service = ctx.app.get(ClientsService);
    const in31Days = new Date(Date.now() + 31 * 86_400_000);
    expect(await service.closeExpiredTerminations(in31Days)).toBeGreaterThanOrEqual(1);

    const detail = await admin.get(`/api/v1/admin/clients/${client.id}`).expect(200);
    expect(detail.body.status).toBe("TERMINATED");
    // L'offre n'est plus active une fois l'accès fermé (§13.2).
    expect(detail.body.subscription).toBeNull();
    const closedSub = await ctx.prisma.subscription.findFirstOrThrow({
      where: { clientId: client.id },
    });
    expect(closedSub.status).toBe("TERMINATED");
    const exportDays =
      (new Date(detail.body.exportEndsAt).getTime() -
        new Date(detail.body.accessEndsAt).getTime()) /
      86_400_000;
    expect(Math.round(exportDays)).toBe(30);
    expect(hookCalls).toContain(`terminated:${client.id}`);

    await agent.get("/api/v1/account").expect(401);
    await ctx
      .http()
      .post("/api/v1/auth/login")
      .send({ login: client.login, password: client.password })
      .expect(403);
    const events = await ctx.prisma.notification.findMany({
      where: { clientId: client.id },
      select: { event: true },
    });
    expect(events.map((e) => e.event)).toEqual(
      expect.arrayContaining([
        "termination.requested",
        "termination.access_closed",
        "grace.started",
      ]),
    );
  });

  it("NOT-01 : notifications du portail visibles par le client et marquables comme lues", async () => {
    const client = await createActiveClient();
    await admin
      .post(`/api/v1/admin/clients/${client.id}/disable`)
      .send({ reason: "Test" })
      .expect(200);
    await admin.post(`/api/v1/admin/clients/${client.id}/reactivate`).expect(200);
    const agent = await signIn(ctx, client.login, client.password, client.phone);
    const list = await agent.get("/api/v1/notifications").expect(200);
    const reactivated = list.body.items.find(
      (n: { event: string }) => n.event === "account.reactivated",
    );
    expect(reactivated).toBeDefined();
    expect(list.body.unread).toBeGreaterThan(0);
    await agent.post(`/api/v1/notifications/${reactivated.id}/read`).expect(204);
    // Un autre client ne peut pas toucher à cette notification.
    const other = await createActiveClient();
    const otherAgent = await signIn(ctx, other.login, other.password, other.phone);
    await otherAgent.post(`/api/v1/notifications/${reactivated.id}/read`).expect(404);

    const history = await admin
      .get(`/api/v1/admin/notifications/history?clientId=${client.id}`)
      .expect(200);
    expect(
      history.body.items.every(
        (n: { recipient: string | null }) => !n.recipient || n.recipient.includes("•"),
      ),
    ).toBe(true);
  });

  it("IAM-01 : le super-administrateur gère l'équipe HOMNET", async () => {
    const superAdmin = await createUser(ctx.prisma, "SUPER_ADMIN");
    const agent = await signIn(ctx, superAdmin.login, superAdmin.password, superAdmin.phone);
    const login = `agent-${uid()}`;
    const created = await agent
      .post("/api/v1/admin/staff")
      .send({
        displayName: "Agent Support",
        login,
        email: `${login}@homnet.cm`,
        phone: uniquePhone(),
        role: "SUPPORT",
      })
      .expect(201);
    expect(created.body).toMatchObject({ login, role: "SUPPORT", status: "ACTIVE" });
    await agent.patch(`/api/v1/admin/staff/${created.body.id}`).send({ role: "ADMIN" }).expect(200);
    await agent.post(`/api/v1/admin/staff/${superAdmin.id}/disable`).expect(422);
    await admin.get("/api/v1/admin/staff").expect(403);
  });

  describe("Abonnement (§13.2, §13.3)", () => {
    it("une offre inconnue ou inactive bloque la création : aucun client créé", async () => {
      const retired = await ctx.prisma.plan.create({
        data: { code: `E2E-OFF-${uid().toUpperCase()}`, name: "Retirée", isActive: false },
      });
      const login = `sans-offre-${uid()}`;
      const res = await admin
        .post("/api/v1/admin/clients")
        .send({
          companyName: "Sans Offre SARL",
          email: `${login}@example.cm`,
          phone: uniquePhone(),
          login,
          planId: retired.id,
        })
        .expect(422);
      expect(res.body.code).toBe("PLAN_UNAVAILABLE");
      expect(await ctx.prisma.client.count({ where: { login } })).toBe(0);
    });

    it("création avec date de début, durée et montant ; renouvellement avec nouvelles conditions", async () => {
      const login = `conditions-${uid()}`;
      // Hier à Douala (UTC+1) : la période démarre à minuit de ce jour-là.
      const startsOn = new Date(Date.now() + 3600000 - 86400000).toISOString().slice(0, 10);
      const created = await admin
        .post("/api/v1/admin/clients")
        .send({
          companyName: "Conditions SARL",
          email: `${login}@example.cm`,
          phone: uniquePhone(),
          login,
          planId: smallPlanId,
          startsOn,
          durationDays: 90,
          priceAmount: 150000,
        })
        .expect(201);
      const detail = await admin.get(`/api/v1/admin/clients/${created.body.id}`).expect(200);
      const sub = detail.body.subscription;
      expect(sub).toMatchObject({ priceAmount: 150000, currency: "XAF" });
      expect(sub.startsAt).toBe(
        new Date(new Date(`${startsOn}T00:00:00Z`).getTime() - 3600000).toISOString(),
      );
      expect(Date.parse(sub.endsAt) - Date.parse(sub.startsAt)).toBe(90 * 86400000);
      expect(sub.history[0]).toMatchObject({
        kind: "ASSIGNED",
        priceAmount: 150000,
        periodEndsAt: sub.endsAt,
      });

      const renewed = await admin
        .post(`/api/v1/admin/clients/${created.body.id}/subscription/renew`)
        .send({ planId: smallPlanId, durationDays: 30, priceAmount: 60000 })
        .expect(200);
      expect(Date.parse(renewed.body.subscription.endsAt) - Date.parse(sub.endsAt)).toBe(
        30 * 86400000,
      );
      expect(renewed.body.subscription.priceAmount).toBe(60000);
      const row = await ctx.prisma.subscription.findFirstOrThrow({
        where: { clientId: created.body.id },
      });
      expect(row.priceAmount).toBe(60000);

      // Conditions invalides : refus serveur, rien n'est modifié.
      const invalid = await admin
        .post(`/api/v1/admin/clients/${created.body.id}/subscription/renew`)
        .send({ planId: smallPlanId, durationDays: 0, priceAmount: -5 })
        .expect(400);
      expect(invalid.body.details.fields.map((f: { field: string }) => f.field).sort()).toEqual([
        "durationDays",
        "priceAmount",
      ]);
      const fixed = await admin
        .post(`/api/v1/admin/clients/${created.body.id}/subscription/renew`)
        .send({ planId: smallPlanId, startsOn })
        .expect(422);
      expect(fixed.body.code).toBe("SUBSCRIPTION_START_FIXED");
    });

    it("change d'offre en cours de période, avec motif, puis refuse la même offre", async () => {
      const client = await createActiveClient();
      const before = client.body.subscription.endsAt;
      const res = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: largePlanId, reason: "Montée en gamme demandée" })
        .expect(200);
      expect(res.body.subscription).toMatchObject({ planId: largePlanId, endsAt: before });
      expect(res.body.subscription.history[0]).toMatchObject({
        kind: "CHANGED",
        reason: "Montée en gamme demandée",
      });
      const audit = await ctx.prisma.auditLog.count({
        where: { clientId: client.id, action: "subscription.changed" },
      });
      expect(audit).toBe(1);

      // Retour à la petite offre : la conservation baisse, le client en est informé.
      await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: smallPlanId, reason: "Retour" })
        .expect(200);
      const notes = await ctx.prisma.notification.findMany({
        where: { clientId: client.id, event: "subscription.changed" },
      });
      expect(notes.length).toBeGreaterThan(0);

      const same = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: smallPlanId, reason: "Rien" })
        .expect(422);
      expect(same.body.code).toBe("SUBSCRIPTION_SAME_PLAN");
      await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: largePlanId })
        .expect(400);
    });

    it("refuse une offre qui ne couvre pas les caméras du client", async () => {
      const client = await createActiveClient();
      await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: largePlanId, reason: "Montée en gamme" })
        .expect(200);
      for (let i = 0; i < 3; i += 1) {
        await ctx.prisma.camera.create({
          data: {
            clientId: client.id,
            name: `Cam ${i}`,
            serialNumber: `E2E-${uid()}`,
            manufacturer: "HIKVISION",
            location: "Test",
          },
        });
      }
      const res = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: smallPlanId, reason: "Baisse" })
        .expect(422);
      expect(res.body.code).toBe("PLAN_CAMERA_LIMIT");
    });

    it("renouvelle avant l'échéance (même offre), puis après l'échéance avec une autre offre", async () => {
      const client = await createActiveClient();
      const end1 = new Date(client.body.subscription.endsAt).getTime();

      const early = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/renew`)
        .send({ planId: largePlanId })
        .expect(422);
      expect(early.body.code).toBe("SUBSCRIPTION_RENEW_SAME_PLAN");

      const renewed = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/renew`)
        .send({ planId: smallPlanId })
        .expect(200);
      expect(new Date(renewed.body.subscription.endsAt).getTime() - end1).toBe(365 * 86_400_000);
      expect(renewed.body.subscription.history[0]).toMatchObject({ kind: "RENEWED" });

      // Échéance dépassée : nouvelle période dès maintenant, avec l'autre offre.
      await ctx.prisma.subscription.updateMany({
        where: { clientId: client.id },
        data: { endsAt: new Date(Date.now() - 86_400_000) },
      });
      const expired = await admin.get(`/api/v1/admin/clients/${client.id}`).expect(200);
      expect(expired.body.subscription.ended).toBe(true);
      const blocked = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: largePlanId, reason: "Trop tard" })
        .expect(422);
      expect(blocked.body.code).toBe("SUBSCRIPTION_ENDED");

      const after = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/renew`)
        .send({ planId: largePlanId })
        .expect(200);
      expect(after.body.subscription).toMatchObject({
        planId: largePlanId,
        status: "ACTIVE",
        ended: false,
      });
      expect(after.body.subscription.history[0]).toMatchObject({ kind: "CHANGED" });

      // Le portail du client voit la nouvelle offre.
      const agent = await signIn(ctx, client.login, client.password, client.phone);
      const offer = await agent.get("/api/v1/portal/offer").expect(200);
      expect(offer.body.status).toBe("active");
    });

    it("attribue une offre à un client qui n'en a pas, une seule fois", async () => {
      const client = await createActiveClient();
      await ctx.prisma.subscription.deleteMany({ where: { clientId: client.id } });
      const res = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription`)
        .send({ planId: largePlanId })
        .expect(200);
      expect(res.body.subscription).toMatchObject({ planId: largePlanId, status: "ACTIVE" });
      const again = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription`)
        .send({ planId: smallPlanId })
        .expect(409);
      expect(again.body.code).toBe("SUBSCRIPTION_EXISTS");
    });

    it("IAM-01 : le support voit l'abonnement mais ne peut pas le modifier", async () => {
      const client = await createActiveClient();
      const support = await createUser(ctx.prisma, "SUPPORT");
      const agent = await signIn(ctx, support.login, support.password, support.phone);
      const detail = await agent.get(`/api/v1/admin/clients/${client.id}`).expect(200);
      expect(detail.body.subscription.planId).toBe(smallPlanId);
      await agent
        .post(`/api/v1/admin/clients/${client.id}/subscription/renew`)
        .send({ planId: smallPlanId })
        .expect(403);
      await agent
        .post(`/api/v1/admin/clients/${client.id}/subscription/change`)
        .send({ planId: largePlanId, reason: "Essai" })
        .expect(403);
    });

    it("ABO-02 : rappel avant échéance, période de grâce de 30 jours puis expiration", async () => {
      const client = await createActiveClient();
      const lifecycle = ctx.app.get(SubscriptionLifecycleService);
      const events = async (event: string) =>
        ctx.prisma.notification.count({ where: { clientId: client.id, event } });

      // Échéance dans 5 jours : un seul rappel (seuil 7 jours), pas de doublon au passage suivant.
      const endsAt = new Date(Date.now() + 5 * 86_400_000);
      await ctx.prisma.subscription.updateMany({
        where: { clientId: client.id },
        data: { endsAt },
      });
      await lifecycle.advance();
      await lifecycle.advance();
      expect(await events("subscription.expiring")).toBeGreaterThan(0);
      const reminders = await events("subscription.expiring");
      await lifecycle.advance();
      expect(await events("subscription.expiring")).toBe(reminders);

      // Échéance passée : période de grâce jusqu'à échéance + 30 jours.
      const graceStart = new Date(endsAt.getTime() + 60_000);
      await lifecycle.advance(graceStart);
      let row = await ctx.prisma.subscription.findFirstOrThrow({ where: { clientId: client.id } });
      expect(row.status).toBe("GRACE_PERIOD");
      expect(row.graceEndsAt?.getTime()).toBe(endsAt.getTime() + 30 * 86_400_000);
      expect(await events("subscription.grace_started")).toBeGreaterThan(0);
      const detail = await admin.get(`/api/v1/admin/clients/${client.id}`).expect(200);
      expect(detail.body.subscription).toMatchObject({
        status: "GRACE_PERIOD",
        ended: true,
        graceEndsAt: row.graceEndsAt?.toISOString(),
      });
      const agent = await signIn(ctx, client.login, client.password, client.phone);
      expect((await agent.get("/api/v1/portal/offer").expect(200)).body.status).toBe("grace");

      // Fin de la grâce : expiré, audité par le système, client notifié ; une seule fois.
      const after = new Date((row.graceEndsAt as Date).getTime() + 60_000);
      await lifecycle.advance(after);
      await lifecycle.advance(after);
      row = await ctx.prisma.subscription.findFirstOrThrow({ where: { clientId: client.id } });
      expect(row.status).toBe("EXPIRED");
      const audits = await ctx.prisma.auditLog.findMany({
        where: {
          clientId: client.id,
          action: { in: ["subscription.grace_started", "subscription.expired"] },
        },
        orderBy: { occurredAt: "asc" },
      });
      expect(audits.map((a) => [a.action, a.actorLabel])).toEqual([
        ["subscription.grace_started", "Système"],
        ["subscription.expired", "Système"],
      ]);
      const expiredNotes = await events("subscription.expired");
      expect(expiredNotes).toBeGreaterThan(0);
      expect((await agent.get("/api/v1/portal/offer").expect(200)).body.status).toBe("expired");

      // Le renouvellement rétablit un abonnement actif.
      const renewed = await admin
        .post(`/api/v1/admin/clients/${client.id}/subscription/renew`)
        .send({ planId: smallPlanId })
        .expect(200);
      expect(renewed.body.subscription).toMatchObject({ status: "ACTIVE", graceEndsAt: null });
    });

    it("ABO-02 : suspension avec motif puis reprise ; le renouvellement ne lève pas la suspension", async () => {
      const client = await createActiveClient();
      const url = `/api/v1/admin/clients/${client.id}/subscription`;

      await admin.post(`${url}/suspend`).send({ reason: "" }).expect(400);
      await admin.post(`${url}/resume`).expect(409);

      const suspended = await admin
        .post(`${url}/suspend`)
        .send({ reason: "Impayé de novembre" })
        .expect(200);
      expect(suspended.body.subscription.status).toBe("SUSPENDED");
      const again = await admin.post(`${url}/suspend`).send({ reason: "Encore" }).expect(409);
      expect(again.body.code).toBe("SUBSCRIPTION_ALREADY_SUSPENDED");
      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { clientId: client.id, action: "subscription.suspended" },
      });
      expect(audit.reason).toBe("Impayé de novembre");
      expect(audit.details).toMatchObject({ previousStatus: "ACTIVE" });
      expect(
        await ctx.prisma.notification.count({
          where: { clientId: client.id, event: "subscription.suspended" },
        }),
      ).toBeGreaterThan(0);

      // Le portail l'affiche ; prolonger la période garde la suspension.
      const agent = await signIn(ctx, client.login, client.password, client.phone);
      expect((await agent.get("/api/v1/portal/offer").expect(200)).body.status).toBe("suspended");
      const renewed = await admin.post(`${url}/renew`).send({ planId: smallPlanId }).expect(200);
      expect(renewed.body.subscription.status).toBe("SUSPENDED");

      // Le support ne peut ni suspendre ni reprendre.
      const support = await createUser(ctx.prisma, "SUPPORT");
      const sAgent = await signIn(ctx, support.login, support.password, support.phone);
      await sAgent.post(`${url}/resume`).expect(403);

      const resumed = await admin.post(`${url}/resume`).expect(200);
      expect(resumed.body.subscription.status).toBe("ACTIVE");
      expect(
        await ctx.prisma.auditLog.count({
          where: { clientId: client.id, action: "subscription.resumed" },
        }),
      ).toBe(1);
    });
  });
});

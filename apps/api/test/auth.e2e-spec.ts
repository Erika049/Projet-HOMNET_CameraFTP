import { createTestApp, createUser, lastCode, signIn, type TestContext } from "./support/app";

/**
 * Connexion en deux étapes (IAM-04, IAM-05, IAM-09) et sessions.
 * Critère de recette : REC-011 (OTP obligatoire avant ouverture de session).
 */
describe("Authentification (e2e)", () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  afterEach(() => {
    (ctx.whatsapp as unknown as { fail: boolean }).fail = false;
  });

  it("REC-011 : le mot de passe seul n'ouvre aucune session", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    const agent = ctx.http();
    const res = await agent
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: user.password })
      .expect(200);

    expect(res.body).toMatchObject({
      channel: "WHATSAPP",
      attemptsRemaining: 5,
      fellBackToSms: false,
    });
    expect(res.body.maskedPhone).toMatch(/^\+237 6•• •• •• \d{2}$/);
    expect(res.headers["set-cookie"]).toBeUndefined();
    await agent.get("/api/v1/auth/me").expect(401);
  });

  it("REC-011 : l'OTP valide ouvre la session (cookies httpOnly)", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    const agent = ctx.http();
    const step1 = await agent
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: user.password });
    const res = await agent
      .post("/api/v1/auth/otp/verify")
      .send({ challengeId: step1.body.challengeId, code: lastCode(ctx, user.phone) })
      .expect(200);

    const cookies = ([] as string[]).concat(res.headers["set-cookie"] ?? []);
    expect(
      cookies.some(
        (c) => c.startsWith("cftp_at=") && /HttpOnly/i.test(c) && /SameSite=Strict/i.test(c),
      ),
    ).toBe(true);
    expect(cookies.some((c) => c.startsWith("cftp_rt=") && /Path=\/api\/v1\/auth/.test(c))).toBe(
      true,
    );
    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body).toMatchObject({ login: user.login, role: "ADMIN" });
    expect(me.body.permissions).toContain("clients.create");
  });

  it("refuse un mauvais mot de passe avec un message neutre et l'audite", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    const res = await ctx
      .http()
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: "Mauvais1!" })
      .expect(401);
    expect(res.body).toMatchObject({
      code: "INVALID_CREDENTIALS",
      message: "Identifiant ou mot de passe incorrect.",
    });
    const unknown = await ctx
      .http()
      .post("/api/v1/auth/login")
      .send({ login: "inconnu-xyz", password: "Mauvais1!" })
      .expect(401);
    expect(unknown.body.message).toBe(res.body.message);

    const log = await ctx.prisma.auditLog.findFirst({
      where: { actorUserId: user.id, action: "auth.login.failed" },
    });
    expect(log).toMatchObject({ success: false, reason: "Mot de passe incorrect" });
  });

  it("PC-6 : 5 tentatives maximum, puis le code est invalidé", async () => {
    const user = await createUser(ctx.prisma, "SUPPORT");
    const agent = ctx.http();
    const { body } = await agent
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: user.password });
    const good = lastCode(ctx, user.phone);
    const bad = good === "000000" ? "111111" : "000000";

    for (let left = 4; left >= 1; left--) {
      const res = await agent
        .post("/api/v1/auth/otp/verify")
        .send({ challengeId: body.challengeId, code: bad })
        .expect(401);
      expect(res.body).toMatchObject({ code: "OTP_INVALID", details: { attemptsRemaining: left } });
    }
    await agent
      .post("/api/v1/auth/otp/verify")
      .send({ challengeId: body.challengeId, code: bad })
      .expect(429);
    // Même le bon code ne fonctionne plus après la 5e erreur.
    await agent
      .post("/api/v1/auth/otp/verify")
      .send({ challengeId: body.challengeId, code: good })
      .expect(401);
  });

  it("PC-6 : le renvoi n'est possible qu'après le délai (2 min)", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    const { body } = await ctx
      .http()
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: user.password });
    const res = await ctx
      .http()
      .post("/api/v1/auth/otp/resend")
      .send({ challengeId: body.challengeId })
      .expect(429);
    expect(res.body.code).toBe("OTP_RESEND_TOO_EARLY");
    expect(new Date(body.resendAvailableAt).getTime() - Date.now()).toBeGreaterThan(110_000);
    expect(new Date(body.expiresAt).getTime() - Date.now()).toBeGreaterThan(290_000);
  });

  it("IAM-09 : bascule automatique sur SMS si WhatsApp est indisponible", async () => {
    (ctx.whatsapp as unknown as { fail: boolean }).fail = true;
    const user = await createUser(ctx.prisma, "ADMIN");
    const agent = ctx.http();
    const { body } = await agent
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: user.password })
      .expect(200);
    expect(body).toMatchObject({ channel: "SMS", fellBackToSms: true });
    expect(ctx.sms.sent.some((m) => m.to === user.phone)).toBe(true);

    await agent
      .post("/api/v1/auth/otp/verify")
      .send({ challengeId: body.challengeId, code: lastCode(ctx, user.phone) })
      .expect(200);
    const stored = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(stored.lastOtpChannel).toBe("SMS");
  });

  it("l'OTP n'est jamais stocké en clair dans l'historique des notifications ni dans l'audit", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    await signIn(ctx, user.login, user.password, user.phone);
    const code = lastCode(ctx, user.phone);
    const notifications = await ctx.prisma.notification.findMany({
      where: { recipient: user.phone },
    });
    expect(notifications.length).toBeGreaterThan(0);
    expect(notifications.every((n) => !n.body.includes(code) && n.body.includes("[masqué]"))).toBe(
      true,
    );
    const audit = await ctx.prisma.auditLog.findMany({ where: { actorUserId: user.id } });
    // Les identifiants du journal sont des BIGINT : JSON.stringify ne sait pas les sérialiser seul.
    const serialized = JSON.stringify(audit, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );
    expect(serialized).not.toContain(code);
  });

  it("rotation du jeton de rafraîchissement et détection de réutilisation", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    const agent = ctx.http();
    const step1 = await agent
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: user.password });
    const verify = await agent
      .post("/api/v1/auth/otp/verify")
      .send({ challengeId: step1.body.challengeId, code: lastCode(ctx, user.phone) });
    const oldRefresh = ([] as string[])
      .concat(verify.headers["set-cookie"] ?? [])
      .find((c) => c.startsWith("cftp_rt="))
      ?.split(";")[0];

    await agent.post("/api/v1/auth/refresh").expect(200);
    // Rejouer l'ancien jeton = vol présumé : toute la famille est révoquée.
    await ctx
      .http()
      .post("/api/v1/auth/refresh")
      .set("Cookie", oldRefresh ?? "")
      .expect(401);
    await agent.post("/api/v1/auth/refresh").expect(401);
    const log = await ctx.prisma.auditLog.findFirst({
      where: { action: "auth.refresh.reuse_detected", entityId: user.id },
    });
    expect(log).not.toBeNull();
  });

  it("la déconnexion révoque la session de l'appareil", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    const agent = await signIn(ctx, user.login, user.password, user.phone);
    await agent.post("/api/v1/auth/logout").expect(204);
    await agent.get("/api/v1/auth/me").expect(401);
    await agent.post("/api/v1/auth/refresh").expect(401);
  });

  it("bloque temporairement un identifiant après trop d'échecs", async () => {
    const user = await createUser(ctx.prisma, "ADMIN");
    for (let i = 0; i < 10; i++) {
      await ctx
        .http()
        .post("/api/v1/auth/login")
        .send({ login: user.login, password: "Mauvais1!" })
        .expect(401);
    }
    const res = await ctx
      .http()
      .post("/api/v1/auth/login")
      .send({ login: user.login, password: user.password })
      .expect(429);
    expect(res.body.code).toBe("LOGIN_TEMPORARILY_BLOCKED");
  });
});

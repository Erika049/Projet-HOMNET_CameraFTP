import "../src/load-env";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import request from "supertest";
import { AuthModule } from "../src/auth/auth.module";

const CLIENT_ID = "12121212-1212-4212-8212-121212121212";
const USER_ID = "13131313-1313-4313-8313-131313131313";
const LOGIN = "auth.integration";
const EMAIL = "auth.integration@example.test";
const PHONE = "+237600000099";
const PASSWORD = "Integration123!";
const NEW_PASSWORD = "Nouveau123!";

describe("Auth intégration base réelle (e2e)", () => {
  let app: INestApplication | undefined;
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = new PrismaClient();
    await cleanup(prisma);

    const clientRole = await prisma.role.upsert({
      where: { code: "client" },
      update: {},
      create: {
        code: "client",
        name: "Client",
        permissions: ["portal:read"],
      },
    });

    await prisma.client.create({
      data: {
        id: CLIENT_ID,
        name: "Client intégration auth",
        status: "actif",
      },
    });

    await prisma.user.create({
      data: {
        id: USER_ID,
        clientId: CLIENT_ID,
        roleId: clientRole.id,
        login: LOGIN,
        email: EMAIL,
        phone: PHONE,
        displayName: "Utilisateur intégration",
        passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }),
        status: "actif",
      },
    });

    const moduleRef = await Test.createTestingModule({ imports: [AuthModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    if (app) await app.close();
    await cleanup(prisma);
    await prisma.$disconnect();
  });

  it("ouvre une session, expose le profil puis la révoque", async () => {
    const agent = request.agent(app!.getHttpServer());

    const login = await agent
      .post("/api/v1/auth/login")
      .send({ login: LOGIN, password: PASSWORD })
      .expect(200);

    expect(login.body).toMatchObject({
      channel: "whatsapp",
      destination: "+237 ••• •• 99",
    });
    expect(login.body.challengeId).toEqual(expect.any(String));
    expect(login.body.debugCode).toMatch(/^\d{6}$/);

    const verify = await agent
      .post("/api/v1/auth/otp/verify")
      .send({ challengeId: login.body.challengeId, code: login.body.debugCode })
      .expect(200);

    expect(verify.body).toMatchObject({
      requiresPasswordChange: false,
      user: {
        id: USER_ID,
        login: LOGIN,
        role: "client",
        clientId: CLIENT_ID,
      },
    });
    const rawCookies = verify.headers["set-cookie"];
    const cookies = Array.isArray(rawCookies) ? rawCookies.join(";") : String(rawCookies ?? "");
    expect(cookies).toContain("session=");
    expect(cookies).toContain("refresh=");
    expect(cookies).toContain("HttpOnly");

    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body).toMatchObject({
      requiresPasswordChange: false,
      user: { id: USER_ID, login: LOGIN },
    });

    const refreshed = await agent.post("/api/v1/auth/refresh").expect(200);
    expect(refreshed.body).toMatchObject({ user: { id: USER_ID } });

    await agent.post("/api/v1/auth/logout").expect(204);
    await agent.get("/api/v1/auth/me").expect(401);
  });

  it("refuse un mot de passe incorrect", async () => {
    await request(app!.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ login: LOGIN, password: "incorrect" })
      .expect(401, {
        code: "AUTH_INVALID_CREDENTIALS",
        message: "Identifiant ou mot de passe incorrect.",
      });
  });

  it("réinitialise le mot de passe par jeton", async () => {
    const forgot = await request(app!.getHttpServer())
      .post("/api/v1/auth/password/forgot")
      .send({ login: LOGIN })
      .expect(202);

    expect(forgot.body.debugToken).toEqual(expect.any(String));

    await request(app!.getHttpServer())
      .post("/api/v1/auth/password/reset")
      .send({ token: forgot.body.debugToken, newPassword: NEW_PASSWORD })
      .expect(204);

    await request(app!.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ login: LOGIN, password: PASSWORD })
      .expect(401);

    await request(app!.getHttpServer())
      .post("/api/v1/auth/login")
      .send({ login: LOGIN, password: NEW_PASSWORD })
      .expect(200);
  });
});

async function cleanup(prisma: PrismaClient): Promise<void> {
  await prisma.authEvent.deleteMany({ where: { userId: USER_ID } });
  await prisma.session.deleteMany({ where: { userId: USER_ID } });
  await prisma.user.deleteMany({ where: { id: USER_ID } });
  await prisma.client.deleteMany({ where: { id: CLIENT_ID } });
}

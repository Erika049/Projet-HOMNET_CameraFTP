import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import { PrismaClient, type Role as UserRole } from "@prisma/client";
import argon2 from "argon2";
import { randomBytes } from "node:crypto";
import request from "supertest";
import type TestAgent from "supertest/lib/agent";
import { AppModule } from "../../src/app.module";
import { configureHttp } from "../../src/app.setup";
import { RedisService } from "../../src/common/redis/redis.service";
import { PrismaService } from "../../src/database/prisma.service";
import {
  MockMessagingProvider,
  SMS_PROVIDER,
  WHATSAPP_PROVIDER,
} from "../../src/modules/notifications/providers/messaging.provider";

export interface TestContext {
  app: NestExpressApplication;
  prisma: PrismaService;
  whatsapp: MockMessagingProvider;
  sms: MockMessagingProvider;
  http: () => TestAgent;
  close: () => Promise<void>;
}

export async function createTestApp(): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ["error"] });
  configureHttp(app);
  await app.init();
  await app.get(RedisService).client.flushdb();
  return {
    app,
    prisma: app.get(PrismaService),
    whatsapp: app.get<MockMessagingProvider>(WHATSAPP_PROVIDER),
    sms: app.get<MockMessagingProvider>(SMS_PROVIDER),
    http: () => request.agent(app.getHttpServer()),
    close: () => app.close(),
  };
}

export const uid = () => randomBytes(4).toString("hex");

/** Numéro camerounais unique pour retrouver les messages envoyés dans les faux fournisseurs. */
export const uniquePhone = () => `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

export async function createUser(
  prisma: PrismaClient,
  role: UserRole,
  options: { password?: string; phone?: string; clientId?: string; login?: string } = {},
): Promise<{ id: string; login: string; password: string; phone: string }> {
  const login = options.login ?? `${role.toLowerCase().replace("_", "-")}-${uid()}`;
  const password = options.password ?? "Secret123!";
  const phone = options.phone ?? uniquePhone();
  const user = await prisma.user.create({
    data: {
      login,
      fullName: `Test ${login}`,
      role,
      phone,
      email: `${login}@example.cm`,
      clientId: options.clientId,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      passwordChangedAt: new Date(),
    },
  });
  return { id: user.id, login, password, phone };
}

/** Dernier code à 6 chiffres (avec ou sans tiret) envoyé à ce numéro (WhatsApp ou SMS simulés). */
export function lastCode(ctx: TestContext, phone: string): string {
  const all = [...ctx.whatsapp.sent, ...ctx.sms.sent].filter((m) => m.to === phone);
  // WhatsApp : « 123456 » ; SMS (modèle HOMNET) : « 123-456 ».
  const match = /(\d{3})-?(\d{3})/.exec(all.at(-1)?.text ?? "");
  if (!match?.[1] || !match[2]) throw new Error(`No code sent to ${phone}`);
  return match[1] + match[2];
}

/** Connexion complète (mot de passe + OTP). Renvoie un agent porteur des cookies de session. */
export async function signIn(
  ctx: TestContext,
  login: string,
  password: string,
  phone: string,
): Promise<TestAgent> {
  const agent = ctx.http();
  const step1 = await agent.post("/api/v1/auth/login").send({ login, password }).expect(200);
  await agent
    .post("/api/v1/auth/otp/verify")
    .send({ challengeId: step1.body.challengeId, code: lastCode(ctx, phone) })
    .expect(200);
  return agent;
}

export function lastLink(ctx: TestContext, phone: string): string {
  const message = ctx.whatsapp.sent.filter((m) => m.to === phone).at(-1)?.text ?? "";
  const match = /token=([\w%-]+)/.exec(message);
  if (!match?.[1]) throw new Error(`No link sent to ${phone}`);
  return decodeURIComponent(match[1]);
}

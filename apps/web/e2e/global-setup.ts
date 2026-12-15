import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "dotenv";

const ROOT = resolve(__dirname, "../../..");
const AUTH_FILE = resolve(__dirname, ".auth/portal.json");
const ACCESS_SECRET = "e2e-access-secret-not-for-prod";
const REFRESH_SECRET = "e2e-refresh-secret-not-for-prod";

config({ path: resolve(ROOT, ".env"), quiet: true });

function e2eDatabaseUrl(): string {
  const base =
    process.env.E2E_DATABASE_URL ??
    process.env.DATABASE_URL ??
    "postgresql://cameraftp:cameraftp@localhost:5432/cameraftp";
  const url = new URL(base);
  if (!url.pathname.endsWith("_e2e")) url.pathname = `${url.pathname}_e2e`;
  return url.toString();
}

function adminDatabaseUrl(databaseUrl: string): string {
  if (process.env.DATABASE_URL_ADMIN) return process.env.DATABASE_URL_ADMIN;
  const url = new URL(databaseUrl);
  url.pathname = "/postgres";
  return url.toString();
}

function signAccessToken(userId: string, sessionVersion: number): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, sv: sessionVersion, typ: "access", iat: now, exp: now + 3_600 }),
  ).toString("base64url");
  const signature = createHmac("sha256", ACCESS_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64url");
  return `${header}.${payload}.${signature}`;
}

export default async function globalSetup(): Promise<void> {
  const databaseUrl = e2eDatabaseUrl();
  const admin = new PrismaClient({ datasources: { db: { url: adminDatabaseUrl(databaseUrl) } } });
  try {
    const name = new URL(databaseUrl).pathname.slice(1);
    if (!/^\w+_e2e$/.test(name)) throw new Error("Le portail E2E exige une base *_e2e");
    const rows = await admin.$queryRawUnsafe<Array<{ datname: string }>>(
      `SELECT datname FROM pg_database WHERE datname = '${name}'`,
    );
    if (rows.length === 0) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    }
  } finally {
    await admin.$disconnect();
  }

  execFileSync(
    process.execPath,
    [resolve(ROOT, "node_modules/prisma/build/index.js"), "migrate", "deploy"],
    {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "inherit",
    },
  );

  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const existing = await prisma.client.findUnique({ where: { login: "e2e-portal" } });
    if (existing) {
      await prisma.notification.deleteMany({ where: { clientId: existing.id } });
      await prisma.exportRequest.deleteMany({ where: { clientId: existing.id } });
      await prisma.evidenceProtection.deleteMany({ where: { clientId: existing.id } });
      await prisma.timelapseVideo.deleteMany({ where: { clientId: existing.id } });
      await prisma.image.deleteMany({ where: { clientId: existing.id } });
      await prisma.dayFolder.deleteMany({ where: { clientId: existing.id } });
      await prisma.camera.deleteMany({ where: { clientId: existing.id } });
      await prisma.subscription.deleteMany({ where: { clientId: existing.id } });
    }

    const clientData = {
      code: "CLI-E2E",
      name: "Chantier E2E",
      contactName: "Awa Kamga",
      email: "e2e-portal@example.cm",
      phone: "+237600000001",
      status: "ACTIVE" as const,
      storagePrefix: "clients/e2e-portal/",
    };
    const client = await prisma.client.upsert({
      where: { login: "e2e-portal" },
      update: clientData,
      create: { login: "e2e-portal", ...clientData },
    });
    const userData = {
      passwordHash: await argon2.hash("Chantier1!", { type: argon2.argon2id }),
      role: "CLIENT" as const,
      status: "ACTIVE" as const,
      fullName: "Awa Kamga",
      email: "e2e-portal@example.cm",
      phone: "+237600000001",
      clientId: client.id,
      mustChangePassword: false,
      passwordChangedAt: new Date(),
    };
    const user = await prisma.user.upsert({
      where: { login: "e2e-portal" },
      update: userData,
      create: { login: "e2e-portal", ...userData },
    });
    const plan = await prisma.plan.upsert({
      where: { code: "PREMIUM" },
      update: {
        name: "Premium",
        maxCameras: 10,
        minCaptureIntervalSec: 1,
        maxImageWidth: 1920,
        maxImageHeight: 1080,
        maxStoredVideos: 50,
        maxConcurrentVideoJobs: 2,
        retentionDays: 7,
        extendedRetentionDays: 30,
        storageQuotaBytes: 500n * 1024n ** 3n,
        supportChannels: ["EMAIL", "PHONE"],
      },
      create: {
        code: "PREMIUM",
        name: "Premium",
        maxCameras: 10,
        minCaptureIntervalSec: 1,
        maxImageWidth: 1920,
        maxImageHeight: 1080,
        maxStoredVideos: 50,
        maxConcurrentVideoJobs: 2,
        retentionDays: 7,
        extendedRetentionDays: 30,
        storageQuotaBytes: 500n * 1024n ** 3n,
        supportChannels: ["EMAIL", "PHONE"],
      },
    });
    await prisma.subscription.create({
      data: {
        clientId: client.id,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() + 365 * 86_400_000),
      },
    });
    const now = new Date();
    const lastImageAt = new Date(now.getTime() - 30_000);
    const camera = await prisma.camera.create({
      data: {
        clientId: client.id,
        name: "Chantier Bonapriso - Grue",
        serialNumber: `SN-E2E-${randomUUID().slice(0, 8)}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
        captureIntervalSeconds: 1,
        lastImageAt,
      },
    });
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const imageCount = 3;
    const totalBytes = Array.from(
      { length: imageCount },
      (_, index) => 240_000 + index * 10_000,
    ).reduce((total, size) => total + size, 0);
    const folder = await prisma.dayFolder.create({
      data: {
        clientId: client.id,
        cameraId: camera.id,
        day,
        imageCount,
        totalBytes,
        firstImageAt: new Date(now.getTime() - imageCount * 60_000),
        lastImageAt,
        currentUntil: new Date(day.getTime() + 7 * 86_400_000),
        retentionEndsAt: new Date(day.getTime() + 37 * 86_400_000),
      },
    });
    await prisma.image.createMany({
      data: Array.from({ length: imageCount }, (_, index) => ({
        clientId: client.id,
        cameraId: camera.id,
        folderId: folder.id,
        originalFilename: `image-${index + 1}.jpg`,
        objectKey: `clients/e2e-portal/camera/${randomUUID()}.jpg`,
        capturedAt: new Date(now.getTime() - (index + 1) * 60_000),
        receivedAt: new Date(now.getTime() - index * 30_000),
        format: "JPEG" as const,
        width: 1280,
        height: 720,
        sizeBytes: 240_000 + index * 10_000,
        sha256: createHash("sha256").update(randomUUID()).digest("hex"),
        status: "AVAILABLE" as const,
      })),
    });

    mkdirSync(resolve(__dirname, ".auth"), { recursive: true });
    writeFileSync(
      AUTH_FILE,
      JSON.stringify(
        {
          cookies: [
            {
              name: "cftp_at",
              value: signAccessToken(user.id, user.sessionVersion),
              domain: "localhost",
              path: "/api",
              expires: Math.floor(Date.now() / 1000) + 3_600,
              httpOnly: true,
              secure: false,
              sameSite: "Strict",
            },
          ],
          origins: [],
        },
        null,
        2,
      ),
    );
  } finally {
    await prisma.$disconnect();
  }

  process.env.JWT_ACCESS_SECRET = ACCESS_SECRET;
  process.env.JWT_REFRESH_SECRET = REFRESH_SECRET;
}

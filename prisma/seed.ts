import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";
import { config } from "dotenv";

config();

const prisma = new PrismaClient();

const DEMO_CLIENT_ID = "90000000-0000-4000-8000-000000000001";
const ADMIN_USER_ID = "90000000-0000-4000-8000-000000000002";
const CLIENT_USER_ID = "90000000-0000-4000-8000-000000000003";
const TEMP_USER_ID = "90000000-0000-4000-8000-000000000004";
const CAMERA_1_ID = "90000000-0000-4000-8000-000000000005";
const CAMERA_2_ID = "90000000-0000-4000-8000-000000000006";
const STANDARD_OFFER_ID = "90000000-0000-4000-8000-000000000007";
const PREMIUM_OFFER_ID = "90000000-0000-4000-8000-000000000008";
const SUBSCRIPTION_ID = "90000000-0000-4000-8000-000000000009";

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "Demo123!";
const STARTED_AT = new Date("2026-01-01T00:00:00.000Z");

async function main(): Promise<void> {
  const passwordHash = await argon2.hash(DEMO_PASSWORD, { type: argon2.argon2id });

  const roles = [
    {
      code: "super_admin",
      name: "Super-administrateur",
      permissions: ["*"],
    },
    {
      code: "admin",
      name: "Administrateur",
      permissions: [
        "clients:*",
        "cameras:*",
        "images:*",
        "videos:*",
        "subscriptions:*",
        "retention:*",
        "admin:*",
      ],
    },
    {
      code: "support",
      name: "Opérateur support",
      permissions: ["clients:read", "cameras:read", "images:read", "videos:read", "incidents:read"],
    },
    {
      code: "client",
      name: "Client",
      permissions: ["portal:read", "images:read", "videos:*", "profile:read"],
    },
  ];

  for (const role of roles) {
    await prisma.role.upsert({
      where: { code: role.code },
      update: { name: role.name, permissions: role.permissions },
      create: role,
    });
  }

  const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: "super_admin" } });
  const clientRole = await prisma.role.findUniqueOrThrow({ where: { code: "client" } });

  await prisma.client.upsert({
    where: { id: DEMO_CLIENT_ID },
    update: { name: "Client démo", status: "actif" },
    create: {
      id: DEMO_CLIENT_ID,
      name: "Client démo",
      status: "actif",
    },
  });

  await prisma.offer.upsert({
    where: { code: "STANDARD" },
    update: {
      name: "Standard",
      maxConcurrentGenerations: 1,
      maxVideos: 10,
      retentionDays: 7,
    },
    create: {
      id: STANDARD_OFFER_ID,
      code: "STANDARD",
      name: "Standard",
      maxConcurrentGenerations: 1,
      maxVideos: 10,
      retentionDays: 7,
    },
  });

  await prisma.offer.upsert({
    where: { code: "PREMIUM" },
    update: {
      name: "Premium",
      maxConcurrentGenerations: 3,
      maxVideos: 100,
      retentionDays: 30,
    },
    create: {
      id: PREMIUM_OFFER_ID,
      code: "PREMIUM",
      name: "Premium",
      maxConcurrentGenerations: 3,
      maxVideos: 100,
      retentionDays: 30,
    },
  });

  const premium = await prisma.offer.findUniqueOrThrow({ where: { code: "PREMIUM" } });

  await prisma.subscription.upsert({
    where: { id: SUBSCRIPTION_ID },
    update: {
      clientId: DEMO_CLIENT_ID,
      offerId: premium.id,
      status: "actif",
      startedAt: STARTED_AT,
    },
    create: {
      id: SUBSCRIPTION_ID,
      clientId: DEMO_CLIENT_ID,
      offerId: premium.id,
      status: "actif",
      startedAt: STARTED_AT,
    },
  });

  await prisma.camera.upsert({
    where: { serialNumber: "DEMO-CAM-01" },
    update: {
      clientId: DEMO_CLIENT_ID,
      name: "Caméra démo 1",
      status: "active",
      captureIntervalSeconds: 3,
    },
    create: {
      id: CAMERA_1_ID,
      clientId: DEMO_CLIENT_ID,
      name: "Caméra démo 1",
      serialNumber: "DEMO-CAM-01",
      status: "active",
      captureIntervalSeconds: 3,
    },
  });

  await prisma.camera.upsert({
    where: { serialNumber: "DEMO-CAM-02" },
    update: {
      clientId: DEMO_CLIENT_ID,
      name: "Caméra démo 2",
      status: "active",
      captureIntervalSeconds: 1,
    },
    create: {
      id: CAMERA_2_ID,
      clientId: DEMO_CLIENT_ID,
      name: "Caméra démo 2",
      serialNumber: "DEMO-CAM-02",
      status: "active",
      captureIntervalSeconds: 1,
    },
  });

  await prisma.user.upsert({
    where: { login: "admin@cameraftp.local" },
    update: {
      passwordHash,
      displayName: "Administrateur Camera FTP",
      email: "admin@cameraftp.local",
      phone: "+237600000001",
      status: "actif",
      mustChangePassword: false,
      roleId: adminRole.id,
      clientId: null,
    },
    create: {
      id: ADMIN_USER_ID,
      login: "admin@cameraftp.local",
      passwordHash,
      displayName: "Administrateur Camera FTP",
      email: "admin@cameraftp.local",
      phone: "+237600000001",
      status: "actif",
      roleId: adminRole.id,
    },
  });

  await prisma.user.upsert({
    where: { login: "awa.kamga" },
    update: {
      passwordHash,
      displayName: "Awa Kamga",
      email: "awa.kamga@example.test",
      phone: "+237600000042",
      status: "actif",
      mustChangePassword: false,
      roleId: clientRole.id,
      clientId: DEMO_CLIENT_ID,
    },
    create: {
      id: CLIENT_USER_ID,
      login: "awa.kamga",
      passwordHash,
      displayName: "Awa Kamga",
      email: "awa.kamga@example.test",
      phone: "+237600000042",
      status: "actif",
      roleId: clientRole.id,
      clientId: DEMO_CLIENT_ID,
    },
  });

  await prisma.user.upsert({
    where: { login: "awa.kamga.temporaire" },
    update: {
      passwordHash,
      displayName: "Awa Kamga (mot de passe temporaire)",
      email: "awa.kamga.temporaire@example.test",
      phone: "+237600000043",
      status: "actif",
      mustChangePassword: true,
      roleId: clientRole.id,
      clientId: DEMO_CLIENT_ID,
    },
    create: {
      id: TEMP_USER_ID,
      login: "awa.kamga.temporaire",
      passwordHash,
      displayName: "Awa Kamga (mot de passe temporaire)",
      email: "awa.kamga.temporaire@example.test",
      phone: "+237600000043",
      phone: "+237600000042",
      status: "actif",
      mustChangePassword: true,
      roleId: clientRole.id,
      clientId: DEMO_CLIENT_ID,
    },
  });

  const settings: Record<string, string> = {
    image_max_size_mb: process.env.IMAGE_MAX_SIZE_MB ?? "5",
    image_allowed_formats: process.env.IMAGE_ALLOWED_FORMATS ?? "jpeg,png",
    timelapse_default_fps: process.env.TIMELAPSE_DEFAULT_FPS ?? "15",
    retention_standard_days: process.env.RETENTION_STANDARD_DAYS ?? "7",
    retention_premium_days: process.env.RETENTION_PREMIUM_DAYS ?? "30",
    retention_total_days: process.env.RETENTION_TOTAL_DAYS ?? "97",
    grace_period_days: process.env.GRACE_PERIOD_DAYS ?? "30",
  };

  for (const [key, value] of Object.entries(settings)) {
    await prisma.systemSetting.upsert({
      where: { key },
      update: { value },
      create: { key, value },
    });
  }

  console.log(
    `Seed terminé : ${roles.length} rôles, 3 utilisateurs, 1 client, 2 caméras et 2 offres.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

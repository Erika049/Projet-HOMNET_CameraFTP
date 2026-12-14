/**
 * Données de test communes (docs/database.md §7). Idempotent : peut être rejoué sur une base
 * existante. Aucune donnée personnelle réelle, mots de passe de développement uniquement.
 *
 *   super-admin : admin / Admin123!      (+237 600 000 001)
 *   support     : support / Support123!  (+237 600 000 002)
 *   client      : client-demo / Demo123! (+237 600 000 010)
 *
 * En développement, les codes OTP s'affichent dans la console de l'API.
 * Les offres, caméras et images de démonstration sont ajoutées par leurs modules respectifs.
 */
import { PrismaClient, type Role } from "@prisma/client";
import argon2 from "argon2";

const prisma = new PrismaClient();

async function upsertStaff(
  login: string,
  fullName: string,
  role: Role,
  password: string,
  phone: string,
): Promise<void> {
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  await prisma.user.upsert({
    where: { login },
    update: {},
    create: {
      login,
      fullName,
      role,
      passwordHash,
      phone,
      email: `${login}@homnet.local`,
      passwordChangedAt: new Date(),
    },
  });
}

async function main(): Promise<void> {
  await upsertStaff("admin", "Admin HOMNET", "SUPER_ADMIN", "Admin123!", "+237672747688");
  await upsertStaff("support", "Support HOMNET", "SUPPORT", "Support123!", "+237600000002");

  const existing = await prisma.client.findUnique({ where: { login: "client-demo" } });
  if (!existing) {
    const seq = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('client_code_seq') AS n`;
    await prisma.client.create({
      data: {
        code: `CLI-${String(seq[0]?.n ?? 1).padStart(4, "0")}`,
        login: "client-demo",
        name: "Client Démo SARL",
        contactName: "Contact Démo",
        email: "client-demo@example.cm",
        phone: "+237600000010",
        address: "Akwa, Douala",
        storagePrefix: "clients/client-demo/",
        users: {
          create: {
            login: "client-demo",
            fullName: "Contact Démo",
            role: "CLIENT",
            email: "client-demo@example.cm",
            phone: "+237600000010",
            passwordHash: await argon2.hash("Demo123!", { type: argon2.argon2id }),
            passwordChangedAt: new Date(),
          },
        },
      },
    });
  }
  await upsertPlans();
  console.log("Seed identité : admin, support, client-demo et offres prêts.");
}

const GO = 1024 ** 3;

async function upsertPlans(): Promise<void> {
  const plans = [
    {
      code: "STANDARD",
      name: "Standard",
      description: "Pour les petits sites : 3 caméras, conservation 7 jours.",
      maxCameras: 3,
      minCaptureIntervalSec: 3,
      maxImageWidth: 1280,
      maxImageHeight: 720,
      retentionDays: 7,
      extendedRetentionDays: 0,
      storageQuotaBytes: BigInt(10 * GO),
      maxConcurrentVideoJobs: 1,
      maxVideoPeriodHours: 24,
      maxStoredVideos: 3,
      maxExportsPerMonth: 5,
      supportChannels: ["EMAIL"],
      validityDays: 365,
    },
    {
      code: "PREMIUM",
      name: "Premium",
      description: "Jusqu'à 10 caméras, 1 image / s, conservation prolongée à J37.",
      maxCameras: 10,
      minCaptureIntervalSec: 1,
      maxImageWidth: 1920,
      maxImageHeight: 1080,
      retentionDays: 7,
      extendedRetentionDays: 30,
      storageQuotaBytes: BigInt(50 * GO),
      maxConcurrentVideoJobs: 2,
      maxVideoPeriodHours: 48,
      maxStoredVideos: 10,
      maxExportsPerMonth: 20,
      supportChannels: ["EMAIL", "PHONE"],
      validityDays: 365,
    },
    {
      code: "ENTREPRISE",
      name: "Entreprise",
      description: "Offre sur devis : caméras, quotas et conservation négociés.",
      isCustom: true,
      maxCameras: null,
      minCaptureIntervalSec: 1,
      maxImageWidth: null,
      maxImageHeight: null,
      retentionDays: 7,
      extendedRetentionDays: 30,
      storageQuotaBytes: null,
      maxConcurrentVideoJobs: 4,
      maxVideoPeriodHours: 72,
      maxStoredVideos: null,
      maxExportsPerMonth: null,
      supportChannels: ["EMAIL", "PHONE"],
      validityDays: null,
    },
  ];
  for (const plan of plans) {
    const { code, ...data } = plan;
    await prisma.plan.upsert({ where: { code }, update: {}, create: { code, ...data } });
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());

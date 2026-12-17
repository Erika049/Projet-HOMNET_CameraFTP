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
  await upsertSettings();
  console.log("Seed identité : admin, support, client-demo, offres et paramètres prêts.");
}

/** Paramètres globaux affichés et modifiables dans /admin/parametres. */
async function upsertSettings(): Promise<void> {
  const settings: { key: string; value: unknown; description: string }[] = [
    { key: "platform.name", value: "Camera FTP", description: "Nom de la plateforme" },
    { key: "platform.ftp_host", value: "ftp.homnet.cm", description: "Adresse du serveur FTP" },
    { key: "platform.timezone", value: "Africa/Douala", description: "Fuseau horaire" },
    { key: "platform.language", value: "fr", description: "Langue de l'interface" },
    { key: "platform.support_email", value: "support@homnet.cm", description: "E-mail du support" },
    {
      key: "platform.support_phone",
      value: "+237 6 90 00 00 00",
      description: "Téléphone du support",
    },
    {
      key: "security.otp_ttl_seconds",
      value: 300,
      description: "Validité du code OTP de connexion (secondes)",
    },
    {
      key: "security.otp_max_attempts",
      value: 5,
      description: "Tentatives de code OTP avant blocage",
    },
    {
      key: "security.session_ttl_hours",
      value: 8,
      description: "Durée de session sans « Rester connecté » (heures)",
    },
    {
      key: "security.download_link_ttl_seconds",
      value: 300,
      description: "Validité des liens de téléchargement (secondes)",
    },
    {
      key: "notifications.otp_whatsapp_enabled",
      value: true,
      description: "Code OTP par WhatsApp",
    },
    {
      key: "notifications.otp_sms_fallback_enabled",
      value: true,
      description: "Repli par SMS si WhatsApp n'est pas reçu",
    },
    {
      key: "notifications.camera_offline_alert_enabled",
      value: true,
      description: "Alerte caméra hors ligne",
    },
    {
      key: "notifications.daily_summary_enabled",
      value: false,
      description: "Résumé quotidien par e-mail",
    },
    {
      key: "reception.max_file_size_mb",
      value: 5,
      description: "Taille maximale d'une image reçue (Mo)",
    },
    {
      key: "reception.allowed_formats",
      value: ["jpeg", "png"],
      description: "Formats d'image acceptés (JPEG et PNG obligatoires)",
    },
    {
      key: "cameras.offline_missed_captures",
      value: 3,
      description: "Captures manquées avant de passer une caméra hors ligne",
    },
    {
      key: "cameras.offline_min_minutes",
      value: 10,
      description: "Délai minimal sans image avant de passer une caméra hors ligne (minutes)",
    },
    {
      key: "retention.grace_period_days",
      value: 7,
      description: "Délai de grâce avant suppression (jours)",
    },
    {
      key: "retention.auto_archive",
      value: "end_of_retention",
      description: "Archivage automatique des dossiers",
    },
    {
      key: "retention.check_pending_requests",
      value: true,
      description: "Vérifier les exports et preuves avant suppression",
    },
    {
      key: "subscription.grace_days",
      value: 30,
      description: "Durée de la période de grâce après la fin d'un abonnement (jours)",
    },
    {
      key: "retention.compression_enabled",
      value: true,
      description: "Compression des images anciennes (version dérivée, original conservé)",
    },
    {
      key: "retention.compression_after_days",
      value: 7,
      description: "Âge minimum d'une image avant compression (jours)",
    },
    {
      key: "retention.compression_batch_size",
      value: 200,
      description: "Nombre max d'images compressées par passage",
    },
    {
      key: "retention.compression_quality",
      value: 70,
      description: "Qualité de la version compressée (1-100)",
    },
  ];
  for (const s of settings) {
    await prisma.setting.upsert({
      where: { key: s.key },
      update: {},
      create: { key: s.key, value: s.value as never, description: s.description },
    });
  }
}

const GO = 1024 ** 3;

async function upsertPlans(): Promise<void> {
  const plans = [
    {
      code: "STANDARD",
      name: "Standard",
      description: "Pour les petits sites : 4 caméras, conservation 7 jours.",
      maxCameras: 4,
      // Limites décidées par HOMNET (PC-2) : 1 image / 3 s, 2 MP, 5 Go.
      minCaptureIntervalSec: 3,
      maxImageWidth: 1920,
      maxImageHeight: 1080,
      retentionDays: 7,
      extendedRetentionDays: 0,
      storageQuotaBytes: BigInt(5 * GO),
      maxConcurrentVideoJobs: 1,
      maxVideoPeriodHours: 12,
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
      // PC-2 : 1 image / s, 4 MP (2688 × 1520, capteur 4 MP Hikvision / Dahua), stockage illimité.
      minCaptureIntervalSec: 1,
      maxImageWidth: 2688,
      maxImageHeight: 1520,
      retentionDays: 7,
      extendedRetentionDays: 30,
      storageQuotaBytes: null,
      maxConcurrentVideoJobs: 2,
      maxVideoPeriodHours: 24,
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
    await prisma.plan.upsert({ where: { code }, update: data, create: { code, ...data } });
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());

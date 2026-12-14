import { z } from "zod";

/**
 * Variables d'environnement de l'API, validées au démarrage. Les valeurs par défaut ne
 * concernent que le développement local ; en production, toute valeur sensible doit être fournie.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:5173"),

  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_ACCESS_TTL: z.string().default("15m"),
  /** Durée d'une session sans « Rester connecté ». */
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(8),
  /** Durée d'une session avec « Rester connecté sur cet appareil ». */
  SESSION_REMEMBER_DAYS: z.coerce.number().int().positive().default(30),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  OTP_RESEND_DELAY_SECONDS: z.coerce.number().int().nonnegative().default(120),
  OTP_MAX_RESENDS: z.coerce.number().int().nonnegative().default(3),
  /** Code « mot de passe oublié » : 10 minutes (spécification HOMNET du 04/12/2026). */
  PASSWORD_RESET_CODE_TTL_SECONDS: z.coerce.number().int().positive().default(600),
  /** Lien de réinitialisation envoyé par un administrateur : 30 minutes. */
  PASSWORD_RESET_LINK_TTL_MINUTES: z.coerce.number().int().positive().default(30),
  /** Échecs de mot de passe tolérés par identifiant sur la fenêtre, avant blocage temporaire. */
  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(10),
  LOGIN_FAILURE_WINDOW_MINUTES: z.coerce.number().int().positive().default(15),

  REDIS_URL: z.string().default("redis://localhost:6379"),

  WHATSAPP_PROVIDER: z.enum(["mock", "techsoft"]).default("mock"),
  WHATSAPP_API_URL: z.string().optional(),
  WHATSAPP_API_TOKEN: z.string().optional(),
  WHATSAPP_SENDER: z.string().optional(),
  SMS_PROVIDER: z.enum(["mock", "techsoft"]).default("mock"),
  SMS_API_URL: z.string().optional(),
  SMS_API_TOKEN: z.string().optional(),
  SMS_SENDER: z.string().optional(),
  /** Pour tester le secours SMS en local : le faux WhatsApp échoue systématiquement. */
  MOCK_WHATSAPP_FAIL: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  SMTP_FROM: z.string().default("Camera FTP <no-reply@cameraftp.local>"),
  /** Désactive l'envoi SMTP (tests automatisés). */
  EMAIL_DISABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  MINIO_ENDPOINT: z.string().default("localhost"),
  MINIO_PORT: z.coerce.number().int().default(9000),
  MINIO_USE_SSL: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  MINIO_ACCESS_KEY: z.string().default("cameraftp"),
  MINIO_SECRET_KEY: z.string().default("cameraftp-secret"),
  MINIO_BUCKET: z.string().default("cameraftp"),

  /** Durée de vie d'un lien de téléchargement émis par l'API (IAM-08). */
  DOWNLOAD_LINK_TTL_SECONDS: z.coerce.number().int().positive().default(300),

  /** Exécute la file de notifications dans le processus de l'API (sinon : apps/worker). */
  NOTIFICATIONS_WORKER_INLINE: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  /** Délai d'accès maintenu après une résiliation (PC-9). */
  TERMINATION_ACCESS_DAYS: z.coerce.number().int().positive().default(30),
  /** Fenêtre d'export après la fermeture de l'accès (PC-9). */
  GRACE_PERIOD_DAYS: z.coerce.number().int().positive().default(30),
});

export type AppConfig = z.infer<typeof envSchema>;

export const APP_CONFIG = Symbol("APP_CONFIG");

export function loadAppConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid API configuration: ${details}`);
  }
  const config = parsed.data;
  if (config.NODE_ENV === "production") {
    for (const key of ["JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET"] as const) {
      if (config[key].startsWith("change-me")) {
        throw new Error(
          `Invalid API configuration: ${key} must be set to a real secret in production`,
        );
      }
    }
    if (!config.COOKIE_SECURE) {
      throw new Error("Invalid API configuration: COOKIE_SECURE must be true in production");
    }
  }
  return config;
}

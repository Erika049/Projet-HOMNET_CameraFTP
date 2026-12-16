/**
 * Environnement des tests de bout en bout : base PostgreSQL et Redis réels (services Docker ou
 * CI), mais base PostgreSQL `<base>_e2e` et base Redis n°15 dédiées, pour ne jamais toucher aux
 * données locales.
 */
import { config } from "dotenv";
import { resolve } from "node:path";

config({ path: resolve(__dirname, "../../../../.env"), quiet: true });

const base =
  process.env.DATABASE_URL ?? "postgresql://cameraftp:cameraftp@localhost:5432/cameraftp";
const url = new URL(base);
process.env.DATABASE_URL_ADMIN ??= url.toString();
if (!url.pathname.endsWith("_e2e")) url.pathname = `${url.pathname}_e2e`;
process.env.DATABASE_URL = url.toString();
process.env.REDIS_URL = process.env.REDIS_URL_E2E ?? "redis://localhost:6379/15";
process.env.NODE_ENV = "test";
process.env.EMAIL_DISABLED = "true";
process.env.WHATSAPP_PROVIDER = "mock";
process.env.SMS_PROVIDER = "mock";
process.env.MOCK_WHATSAPP_FAIL = "false";
process.env.JWT_ACCESS_SECRET ??= "e2e-access-secret-not-for-prod";
process.env.JWT_REFRESH_SECRET ??= "e2e-refresh-secret-not-for-prod";
// Secret de l'appel SFTPGo -> API (ingestion) : exigé au démarrage de l'API, absent en CI.
process.env.SFTPGO_WEBHOOK_SECRET ??= "e2e-webhook-secret-not-for-prod";
process.env.APP_URL = "http://localhost:5173";
process.env.MINIO_ENDPOINT ??= "localhost";
process.env.MINIO_PORT ??= "9000";
process.env.MINIO_USE_SSL ??= "false";
process.env.MINIO_ACCESS_KEY ??= "cameraftp";
process.env.MINIO_SECRET_KEY ??= "cameraftp-secret";
process.env.MINIO_BUCKET ??= "cameraftp";

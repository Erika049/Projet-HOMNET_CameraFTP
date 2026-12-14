export const SFTPGO_CONFIG = Symbol("SFTPGO_CONFIG");

export type SftpgoConfig = {
  baseUrl: string;
  adminUser: string;
  adminPassword: string;
  timeoutMs: number;
  cameraHomePrefix: string;
};

export function loadSftpgoConfig(): SftpgoConfig {
  const adminPassword = process.env.SFTPGO_ADMIN_PASSWORD ?? "admin";
  const nodeEnv = process.env.NODE_ENV ?? "development";

  if (nodeEnv === "production" && adminPassword === "admin") {
    throw new Error("Le mot de passe administrateur SFTPGo doit être configuré en production.");
  }

  return {
    baseUrl: (process.env.SFTPGO_ADMIN_URL ?? "http://localhost:8080").replace(/\/+$/, ""),
    adminUser: process.env.SFTPGO_ADMIN_USER ?? "admin",
    adminPassword,
    timeoutMs: positiveInteger(process.env.SFTPGO_HTTP_TIMEOUT_MS, 5_000),
    cameraHomePrefix: (process.env.SFTPGO_CAMERA_HOME_PREFIX ?? "/srv/sftpgo/data/cameras").replace(
      /\/+$/,
      "",
    ),
  };
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

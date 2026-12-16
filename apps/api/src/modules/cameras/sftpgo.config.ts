export const SFTPGO_CONFIG = Symbol("SFTPGO_CONFIG");

export type SftpgoConfig = {
  baseUrl: string;
  adminUser: string;
  adminPassword: string;
  timeoutMs: number;
  cameraHomePrefix: string;
  /** Stockage objet où SFTPGo écrit les dépôts des caméras (ADR-0013). */
  storage: SftpgoStorageConfig;
};

export type SftpgoStorageConfig = {
  bucket: string;
  region: string;
  /** Adresse de MinIO vue depuis le conteneur SFTPGo (et non depuis l'API). */
  endpoint: string;
  accessKey: string;
  secretKey: string;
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
    storage: {
      bucket: process.env.MINIO_BUCKET ?? "cameraftp",
      region: process.env.MINIO_REGION ?? "us-east-1",
      endpoint: (process.env.SFTPGO_S3_ENDPOINT ?? "http://minio:9000").replace(/\/+$/, ""),
      accessKey: process.env.MINIO_ACCESS_KEY ?? "",
      secretKey: process.env.MINIO_SECRET_KEY ?? "",
    },
  };
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

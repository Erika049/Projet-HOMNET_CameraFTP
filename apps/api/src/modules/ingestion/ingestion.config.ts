export const INGESTION_HOOK_CONFIG = Symbol("INGESTION_HOOK_CONFIG");

export type IngestionHookConfig = {
  /** Adresse de l'API appelée par SFTPGo (depuis son conteneur). */
  url: string;
  /** Secret partagé avec SFTPGo (authentification HTTP Basic de l'appel). */
  secret: string;
  /** Installe ou met à jour l'appel dans SFTPGo au démarrage de l'API. */
  provision: boolean;
};

const DEFAULT_URL = "http://host.docker.internal:3000/api/v1/internal/ingestion/sftpgo-events";

export function loadIngestionHookConfig(env: NodeJS.ProcessEnv = process.env): IngestionHookConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const secret = env.SFTPGO_WEBHOOK_SECRET ?? "";
  if (secret.length < 16) {
    throw new Error("SFTPGO_WEBHOOK_SECRET doit contenir au moins 16 caractères.");
  }
  if (nodeEnv === "production" && secret.startsWith("change-me")) {
    throw new Error("SFTPGO_WEBHOOK_SECRET doit être un vrai secret en production.");
  }
  const url = env.SFTPGO_WEBHOOK_URL?.trim() || DEFAULT_URL;
  if (!/^https?:\/\//.test(url)) throw new Error("SFTPGO_WEBHOOK_URL doit être une URL http(s).");
  return {
    url,
    secret,
    // Jamais pendant les tests automatisés : ils ne doivent pas reconfigurer le SFTPGo local.
    provision: nodeEnv !== "test" && env.SFTPGO_WEBHOOK_PROVISION !== "false",
  };
}

import {
  RETENTION_DEFAULTS,
  RETENTION_SETTINGS,
  type RetentionAutoArchiveMode,
  retentionAutoArchiveSchema,
  retentionCheckPendingRequestsSchema,
  retentionCompressionQualitySchema,
  retentionGracePeriodSchema,
} from "@camera-ftp/shared";
import type { ZodType } from "zod";
import type { PlatformSettingsService } from "./platform-settings.service";

export interface RetentionSettings {
  /** Qualité JPEG des copies compressées (CON-03). */
  compressionQuality: number;
  /** Délai de grâce avant suppression, inclus dans les 97 jours (PC-1, PC-7). */
  gracePeriodDays: number;
  /** Archivage automatique des dossiers par le moteur de conservation. */
  autoArchive: RetentionAutoArchiveMode;
  /** La suppression attend la fin des exports en cours (CON-04). */
  checkPendingRequests: boolean;
}

/**
 * Paramètres → Conservation et suppression. Une valeur absente ou invalide en base retombe sur
 * la valeur par défaut documentée (qualité 60, grâce 30 jours, archivage à la sortie de
 * l'accès client, contrôle des exports activé) : le moteur ne s'arrête jamais sur un réglage.
 */
export async function readRetentionSettings(
  settings: PlatformSettingsService,
): Promise<RetentionSettings> {
  const read = async <T>(key: string, schema: ZodType<T>, fallback: T): Promise<T> => {
    const parsed = schema.safeParse(await settings.get<unknown>(key, fallback));
    return parsed.success ? parsed.data : fallback;
  };
  return {
    compressionQuality: await read(
      RETENTION_SETTINGS.compressionQuality,
      retentionCompressionQualitySchema,
      RETENTION_DEFAULTS.compressionQuality,
    ),
    gracePeriodDays: await read(
      RETENTION_SETTINGS.gracePeriodDays,
      retentionGracePeriodSchema,
      RETENTION_DEFAULTS.gracePeriodDays,
    ),
    autoArchive: await read(
      RETENTION_SETTINGS.autoArchive,
      retentionAutoArchiveSchema,
      RETENTION_DEFAULTS.autoArchive,
    ),
    checkPendingRequests: await read(
      RETENTION_SETTINGS.checkPendingRequests,
      retentionCheckPendingRequestsSchema,
      RETENTION_DEFAULTS.checkPendingRequests,
    ),
  };
}

import {
  type ImageFormat,
  RECEPTION_DEFAULTS,
  RECEPTION_SETTINGS,
  receptionAllowedFormatsSchema,
  receptionMaxFileSizeSchema,
  receptionQuarantineRetentionSchema,
  RETENTION_DEFAULTS,
  RETENTION_SETTINGS,
  retentionCompressionQualitySchema,
} from "@camera-ftp/shared";
import type { PlatformSettingsService } from "./platform-settings.service";

const MB = 1024 * 1024;

export interface ReceptionSettings {
  /** Taille maximale d'une image, en octets. */
  maxFileSizeBytes: number;
  allowedFormats: ImageFormat[];
}

/**
 * Paramètres de réception en vigueur (CAM-10). Une valeur absente ou invalide en base retombe
 * sur la valeur par défaut documentée (5 Mo, JPEG et PNG) : la réception ne s'arrête jamais
 * sur un paramètre mal saisi.
 */
export async function readReceptionSettings(
  settings: PlatformSettingsService,
): Promise<ReceptionSettings> {
  const size = receptionMaxFileSizeSchema.safeParse(
    await settings.get<unknown>(RECEPTION_SETTINGS.maxFileSizeMb, RECEPTION_DEFAULTS.maxFileSizeMb),
  );
  const formats = receptionAllowedFormatsSchema.safeParse(
    await settings.get<unknown>(
      RECEPTION_SETTINGS.allowedFormats,
      RECEPTION_DEFAULTS.allowedFormats,
    ),
  );
  return {
    maxFileSizeBytes: (size.success ? size.data : RECEPTION_DEFAULTS.maxFileSizeMb) * MB,
    allowedFormats: formats.success ? formats.data : [...RECEPTION_DEFAULTS.allowedFormats],
  };
}

/** Durée de conservation des fichiers refusés en quarantaine (30 jours si absente ou invalide). */
export async function readQuarantineRetentionDays(
  settings: PlatformSettingsService,
): Promise<number> {
  const days = receptionQuarantineRetentionSchema.safeParse(
    await settings.get<unknown>(
      RECEPTION_SETTINGS.quarantineRetentionDays,
      RECEPTION_DEFAULTS.quarantineRetentionDays,
    ),
  );
  return days.success ? days.data : RECEPTION_DEFAULTS.quarantineRetentionDays;
}

/** Qualité JPEG des copies compressées (CON-03) ; 60 si absente ou invalide. */
export async function readCompressionQuality(settings: PlatformSettingsService): Promise<number> {
  const quality = retentionCompressionQualitySchema.safeParse(
    await settings.get<unknown>(
      RETENTION_SETTINGS.compressionQuality,
      RETENTION_DEFAULTS.compressionQuality,
    ),
  );
  return quality.success ? quality.data : RETENTION_DEFAULTS.compressionQuality;
}

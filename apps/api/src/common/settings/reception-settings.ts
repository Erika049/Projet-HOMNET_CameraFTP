import {
  type ImageFormat,
  RECEPTION_DEFAULTS,
  RECEPTION_SETTINGS,
  receptionAllowedFormatsSchema,
  receptionMaxFileSizeSchema,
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

import {
  CAMERA_ACTIVITY_DEFAULTS,
  CAMERA_ACTIVITY_SETTINGS,
  cameraOfflineMinMinutesSchema,
  cameraOfflineMissedCapturesSchema,
} from "@camera-ftp/shared";
import type { PlatformSettingsService } from "./platform-settings.service";

export interface CameraActivitySettings {
  offlineMissedCaptures: number;
  offlineMinMinutes: number;
}

/** Réglages de détection d'inactivité (CAM-06) ; valeur invalide en base → valeur par défaut. */
export async function readCameraActivitySettings(
  settings: PlatformSettingsService,
): Promise<CameraActivitySettings> {
  const missed = cameraOfflineMissedCapturesSchema.safeParse(
    await settings.get<unknown>(
      CAMERA_ACTIVITY_SETTINGS.offlineMissedCaptures,
      CAMERA_ACTIVITY_DEFAULTS.offlineMissedCaptures,
    ),
  );
  const minMinutes = cameraOfflineMinMinutesSchema.safeParse(
    await settings.get<unknown>(
      CAMERA_ACTIVITY_SETTINGS.offlineMinMinutes,
      CAMERA_ACTIVITY_DEFAULTS.offlineMinMinutes,
    ),
  );
  return {
    offlineMissedCaptures: missed.success
      ? missed.data
      : CAMERA_ACTIVITY_DEFAULTS.offlineMissedCaptures,
    offlineMinMinutes: minMinutes.success
      ? minMinutes.data
      : CAMERA_ACTIVITY_DEFAULTS.offlineMinMinutes,
  };
}

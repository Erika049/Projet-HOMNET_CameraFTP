import { Injectable, Logger } from "@nestjs/common";
import { cameraOfflineDelaySeconds } from "@camera-ftp/shared";
import type { CameraStatus, Prisma } from "@prisma/client";
import { readCameraActivitySettings } from "../../common/settings/camera-activity-settings";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { PrismaService } from "../../database/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";

/** Réglage existant (Paramètres → Notifications) : prévenir le client et HOMNET. */
const ALERT_SETTING = "notifications.camera_offline_alert_enabled";

/** Motifs inscrits dans l'historique des états : base de l'historique des interruptions (§11.4). */
export const OFFLINE_REASON = "Aucune image reçue dans le délai attendu";
export const BACK_ONLINE_REASON = "Images de nouveau reçues";

export type ActivitySweepResult = { wentOffline: number; backOnline: number };

type CameraRow = {
  id: string;
  name: string;
  clientId: string | null;
  captureIntervalSeconds: number;
  lastImageAt: Date | null;
};

/**
 * États de la caméra et détection d'inactivité (CAM-06, cahier des charges §6.5).
 *
 * - Active → hors ligne : aucune image depuis le délai propre à la caméra (N captures
 *   manquées selon sa fréquence configurée, avec un minimum), tous deux paramétrables.
 * - Hors ligne → active : une image est de nouveau reçue dans ce délai.
 * - En attente (aucune première image), suspendue et désassociée ne sont jamais modifiées ici.
 *
 * Chaque changement est inscrit dans l'historique des états (début et fin des interruptions,
 * CAM-08) et prévient le client et HOMNET (`camera.offline`, `camera.back_online`) si
 * l'alerte est activée dans les paramètres.
 */
@Injectable()
export class CameraActivityService {
  private readonly logger = new Logger(CameraActivityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: PlatformSettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  async sweep(now: Date = new Date()): Promise<ActivitySweepResult> {
    const activity = await readCameraActivitySettings(this.settings);
    const alerts = await this.settings.getBoolean(ALERT_SETTING, true);
    const delayMs = (camera: CameraRow) =>
      cameraOfflineDelaySeconds(camera.captureIntervalSeconds, activity) * 1_000;
    // Aucun délai n'est inférieur au minimum : seules ces caméras peuvent être en retard.
    const earliestLate = new Date(now.getTime() - activity.offlineMinMinutes * 60_000);
    const select = {
      id: true,
      name: true,
      clientId: true,
      captureIntervalSeconds: true,
      lastImageAt: true,
    } as const;

    const [activeCandidates, offline] = await Promise.all([
      this.prisma.camera.findMany({
        where: { status: "ACTIVE", lastImageAt: { lt: earliestLate } },
        select,
      }),
      this.prisma.camera.findMany({ where: { status: "OFFLINE" }, select }),
    ]);

    let wentOffline = 0;
    for (const camera of activeCandidates) {
      if (!camera.lastImageAt) continue;
      if (now.getTime() - camera.lastImageAt.getTime() < delayMs(camera)) continue;
      // Garde : la caméra n'a pas changé d'état ni reçu d'image entre-temps. L'interruption
      // commence à la dernière image reçue (même date que l'alerte envoyée au client).
      const changed = await this.transition(
        { id: camera.id, status: "ACTIVE", lastImageAt: camera.lastImageAt },
        { from: "ACTIVE", to: "OFFLINE", reason: OFFLINE_REASON, at: camera.lastImageAt },
      );
      if (!changed) continue;
      wentOffline += 1;
      if (alerts) await this.notify("camera.offline", camera, camera.lastImageAt);
    }

    let backOnline = 0;
    for (const camera of offline) {
      if (!camera.lastImageAt) continue;
      if (now.getTime() - camera.lastImageAt.getTime() >= delayMs(camera)) continue;
      // Fin de l'interruption : reprise des images.
      const changed = await this.transition(
        { id: camera.id, status: "OFFLINE" },
        { from: "OFFLINE", to: "ACTIVE", reason: BACK_ONLINE_REASON, at: camera.lastImageAt },
      );
      if (!changed) continue;
      backOnline += 1;
      if (alerts) await this.notify("camera.back_online", camera, camera.lastImageAt);
    }

    return { wentOffline, backOnline };
  }

  /** Changement d'état gardé et son inscription dans l'historique, en une transaction. */
  private transition(
    where: Prisma.CameraWhereInput & { id: string },
    change: { from: CameraStatus; to: CameraStatus; reason: string; at: Date },
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.camera.updateMany({ where, data: { status: change.to } });
      if (count === 0) return false;
      await tx.cameraStatusHistory.create({
        data: {
          cameraId: where.id,
          fromStatus: change.from,
          toStatus: change.to,
          reason: change.reason,
          changedAt: change.at,
        },
      });
      return true;
    });
  }

  private async notify(
    event: "camera.offline" | "camera.back_online",
    camera: CameraRow,
    since: Date,
  ): Promise<void> {
    if (!camera.clientId) return;
    try {
      await this.notifications.notify({
        event,
        clientId: camera.clientId,
        payload: { cameraName: camera.name, since: formatDouala(since) },
        // Une alerte par caméra et par type toutes les 30 minutes au plus (caméra instable).
        dedupeKey: `camera:${camera.id}`,
        dedupeWindowSeconds: 30 * 60,
      });
    } catch {
      // L'état reste à jour même si l'envoi échoue ; l'échec est visible dans les journaux.
      this.logger.warn(`Notification ${event} non envoyée pour la caméra ${camera.id}.`);
    }
  }
}

/** « 17/12/2026 09:15 », heure de Douala (alertes caméra). */
export function formatDouala(at: Date): string {
  return at.toLocaleString("fr-FR", {
    timeZone: "Africa/Douala",
    dateStyle: "short",
    timeStyle: "short",
  });
}

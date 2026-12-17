import { Injectable, Logger } from "@nestjs/common";
import { type CameraAlert, captureRateLabel, STORAGE_ALERT_RATIO } from "@camera-ftp/shared";
import { PrismaService } from "../../database/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { formatDouala } from "./camera-activity.service";

const HOUR_S = 60 * 60;

/**
 * Dépassements des limites de l'offre constatés à la réception par le worker (CAM-11, décision
 * HOMNET PC-2) : le client et HOMNET (console) sont prévenus, au plus une fois par heure et par
 * caméra, ou une fois par jour et par palier de stockage.
 */
@Injectable()
export class CameraAlertsService {
  private readonly logger = new Logger(CameraAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async handle(alert: CameraAlert): Promise<void> {
    if (alert.kind === "STORAGE_THRESHOLD") return this.storage(alert);
    if (alert.kind === "INCOMING_BACKLOG") return this.backlog(alert);

    const camera = await this.prisma.camera.findUnique({
      where: { id: alert.cameraId },
      select: { id: true, name: true, clientId: true },
    });
    if (!camera?.clientId) {
      this.logger.warn(`Alerte ${alert.kind} ignorée : caméra ${alert.cameraId} sans client.`);
      return;
    }
    if (alert.kind === "RATE_LIMITED") {
      await this.notifications.notify({
        event: "camera.rate_limited",
        clientId: camera.clientId,
        payload: { cameraName: camera.name, limit: captureRateLabel(alert.minCaptureIntervalSec) },
        dedupeKey: `camera:${camera.id}`,
        dedupeWindowSeconds: HOUR_S,
      });
      return;
    }
    await this.notifications.notify({
      event: "camera.resolution_exceeded",
      clientId: camera.clientId,
      payload: {
        cameraName: camera.name,
        resolution: `${alert.width} × ${alert.height}`,
        limit: `${alert.maxWidth} × ${alert.maxHeight}`,
      },
      dedupeKey: `camera:${camera.id}`,
      dedupeWindowSeconds: HOUR_S,
    });
  }

  /** Réception bloquée (CAM-12) : HOMNET seul est prévenu, au plus une fois par heure. */
  private async backlog(alert: Extract<CameraAlert, { kind: "INCOMING_BACKLOG" }>) {
    await this.notifications.notify({
      event: "reception.backlog",
      payload: { count: alert.count, since: formatDouala(new Date(alert.oldestAt)) },
      dedupeKey: "incoming",
      dedupeWindowSeconds: HOUR_S,
    });
  }

  private async storage(alert: Extract<CameraAlert, { kind: "STORAGE_THRESHOLD" }>) {
    const client = await this.prisma.client.findUnique({
      where: { id: alert.clientId },
      select: { id: true, name: true },
    });
    if (!client) return;
    const full = alert.usedBytes >= alert.quotaBytes;
    await this.notifications.notify({
      event: "storage.threshold",
      clientId: client.id,
      payload: {
        companyName: client.name,
        used: formatGb(alert.usedBytes),
        quota: formatGb(alert.quotaBytes),
        percent: Math.min(100, Math.floor((alert.usedBytes / alert.quotaBytes) * 100)),
      },
      dedupeKey: `${client.id}:${full ? 100 : STORAGE_ALERT_RATIO * 100}`,
      dedupeWindowSeconds: 24 * HOUR_S,
    });
  }
}

/** « 4,6 Go » : unités binaires, comme le quota appliqué par le worker. */
function formatGb(bytes: number): string {
  return `${(bytes / 1024 ** 3).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Go`;
}

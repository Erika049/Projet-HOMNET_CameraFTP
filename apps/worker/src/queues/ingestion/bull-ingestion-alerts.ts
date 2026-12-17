import { CAMERA_ALERT_JOB_NAME, type CameraAlert, STORAGE_ALERT_RATIO } from "@camera-ftp/shared";
import type { Queue } from "bullmq";
import type { IngestionAlerts } from "./ingestion.processor";

const HOUR_MS = 60 * 60 * 1_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Identifiant de tâche d'une alerte : une même alerte n'est mise en file qu'une fois par
 * période (heure pour une caméra, jour et palier 90 % / 100 % pour le stockage), même si la
 * caméra continue d'envoyer des images en trop à chaque seconde.
 */
export function cameraAlertJobId(alert: CameraAlert, now: Date): string {
  switch (alert.kind) {
    case "RATE_LIMITED":
      return `rate-${alert.cameraId}-${Math.floor(now.getTime() / HOUR_MS)}`;
    case "RESOLUTION_EXCEEDED":
      return `resolution-${alert.cameraId}-${Math.floor(now.getTime() / HOUR_MS)}`;
    case "STORAGE_THRESHOLD": {
      const level = alert.usedBytes >= alert.quotaBytes ? 100 : STORAGE_ALERT_RATIO * 100;
      return `storage-${alert.clientId}-${level}-${Math.floor(now.getTime() / DAY_MS)}`;
    }
    case "INCOMING_BACKLOG":
      return `backlog-${Math.floor(now.getTime() / HOUR_MS)}`;
  }
}

/** Alertes de limite d'offre déposées dans la file camera-alerts, consommée par l'API. */
export class BullIngestionAlerts implements IngestionAlerts {
  constructor(
    private readonly queue: Pick<Queue, "add">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async send(alert: CameraAlert): Promise<void> {
    await this.queue.add(CAMERA_ALERT_JOB_NAME, alert, {
      jobId: cameraAlertJobId(alert, this.now()),
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      // Conservée un jour : un doublon de la même période est ignoré par BullMQ.
      removeOnComplete: { age: 24 * 60 * 60 },
      removeOnFail: { age: 7 * 24 * 60 * 60 },
    });
  }
}

import { z } from "zod";
import { paginationSchema } from "./identity";

/**
 * Événements notifiés (§14). Chaque module déclenche un événement par son code ; le module
 * notifications choisit les canaux, rédige le message et historise chaque envoi (NOT-01, NOT-02).
 */
export const NOTIFICATION_EVENTS = [
  // Compte (Dév. 2)
  "account.created",
  "account.disabled",
  "account.reactivated",
  "account.password_reset_link",
  "account.password_changed",
  "account.contact_changed",
  // Caméras (Dév. 1)
  "camera.offline",
  "camera.back_online",
  "camera.rate_limited",
  "camera.resolution_exceeded",
  "reception.backlog",
  // Vidéos (Dév. 3)
  "video.ready",
  "video.failed",
  // Stockage et abonnement (Dév. 4)
  "storage.threshold",
  "subscription.expiring",
  "subscription.expired",
  "subscription.changed",
  "subscription.grace_started",
  "subscription.suspended",
  "subscription.resumed",
  // Résiliation et conservation (Dév. 2 / Dév. 4)
  "termination.requested",
  "termination.access_closed",
  "grace.started",
  "export.requested",
  "export.approved",
  "export.rejected",
  "export.ready",
  "export.failed",
  "evidence.requested",
  "evidence.renewal_requested",
  "evidence.validated",
  "evidence.renewed",
  "evidence.renewal_rejected",
  "evidence.ended",
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export const NOTIFICATION_CHANNELS = ["EMAIL", "WHATSAPP", "SMS", "PORTAL", "CONSOLE"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export interface PortalNotification {
  id: string;
  event: string;
  subject: string;
  body: string;
  createdAt: string;
  readAt: string | null;
}

/** Liste de la cloche et de la page Notifications : toutes, ou seulement les non lues. */
export const notificationListQuerySchema = paginationSchema.extend({
  unread: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
});
export type NotificationListQuery = z.output<typeof notificationListQuerySchema>;

/** Résultat de « Tout marquer comme lu ». */
export interface NotificationsReadAll {
  updated: number;
}

/** Résultat de « Tout supprimer ». */
export interface NotificationsDeleted {
  deleted: number;
}

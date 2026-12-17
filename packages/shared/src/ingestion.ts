import { z } from "zod";

/** File BullMQ des dépôts à traiter (contrôles, classement), consommée par apps/worker. */
export const INGESTION_QUEUE = "ingestion";
export const INGESTION_JOB_NAME = "process-upload";

/**
 * Reprises d'un dépôt dont le traitement échoue (base, MinIO ou Redis indisponible, CAM-12) :
 * 8 tentatives espacées de 15 s à 16 min, soit environ 30 minutes de panne couvertes. Au-delà,
 * le rattrapage du worker relance la tâche tant que le fichier reste dans incoming/.
 */
export const INGESTION_JOB_OPTIONS = {
  attempts: 8,
  backoff: { type: "exponential" as const, delay: 15_000 },
  removeOnComplete: 1_000,
  removeOnFail: 5_000,
};

/**
 * Un fichier encore dans incoming/ après ce délai signale une réception bloquée : HOMNET est
 * prévenu (console), au plus une fois par heure.
 */
export const INCOMING_BACKLOG_ALERT_MINUTES = 45;

/**
 * Stockage des dépôts (ADR-0013) : SFTPGo écrit chaque fichier de caméra directement dans
 * MinIO, sous `incoming/<caméra>/`. Les fichiers refusés par les contrôles sont isolés sous
 * `quarantine/<caméra>/AAAA/MM/JJ/`.
 */
export const INCOMING_PREFIX = "incoming";
export const QUARANTINE_PREFIX = "quarantine";

export function incomingCameraPrefix(cameraId: string): string {
  return `${INCOMING_PREFIX}/${cameraId}/`;
}

/** Dépôt réussi signalé par SFTPGo, à contrôler puis classer (étapes CAM-04 et CAM-05). */
export const ingestionJobDataSchema = z.object({
  /** Identifiant unique de l'événement SFTPGo : sert d'identifiant de tâche (pas de doublon). */
  eventId: z.string().min(1).max(64),
  cameraId: z.string().uuid(),
  transferUsername: z.string().min(1).max(60),
  /** Chemin du fichier vu par la caméra, depuis la racine de son compte (ex. /img.jpg). */
  virtualPath: z.string().startsWith("/").max(1024),
  /** Clé de l'objet déposé dans MinIO, toujours sous incoming/<caméra>/. */
  objectKey: z.string().min(1).max(1024),
  sizeBytes: z.number().int().nonnegative(),
  protocol: z.enum(["FTP", "SFTP"]),
  /** Date de réception (J0 contractuel), ISO 8601. */
  receivedAt: z.string().datetime(),
});
export type IngestionJobData = z.infer<typeof ingestionJobDataSchema>;

/** Image ayant passé tous les contrôles, classée chez son client (CAM-05). */
export interface AcceptedUpload {
  /** Identifiant de l'image créée (table images). */
  imageId: string;
  dayFolderId: string;
  /** Clé définitive : clients/<login>/<caméra>/AAAA/MM/JJ/<fichier>. */
  objectKey: string;
  format: "JPEG" | "PNG" | "BMP" | "WEBP";
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  /**
   * Date de prise de vue (EXIF ou nom Hikvision) si elle est plausible ; à défaut, la date de
   * réception sert de référence (cahier des charges §10.2).
   */
  capturedAt: string;
  capturedAtReliable: boolean;
}

/**
 * Événement « upload » envoyé par l'action HTTP de SFTPGo, en paramètres d'URL : SFTPGo les
 * encode, contrairement au corps de requête où un nom de fichier pourrait injecter des champs.
 * `status` : 1 réussi, 2 erreur, 3 taille ou quota dépassé.
 */
export const sftpgoUploadEventSchema = z.object({
  uid: z.string().regex(/^[\w-]{8,64}$/, "Identifiant d'événement invalide."),
  event: z.literal("upload"),
  status: z.enum(["1", "2", "3"]).transform(Number),
  username: z.string().min(1).max(60),
  virtualPath: z.string().startsWith("/").max(1024),
  fsPath: z.string().min(1).max(2048),
  fileSize: z.coerce.number().int().nonnegative(),
  protocol: z.string().max(20),
  /** Horodatage SFTPGo en nanosecondes depuis l'époque Unix. */
  timestamp: z.string().regex(/^\d{10,20}$/),
  error: z.string().max(1000).optional().default(""),
});
export type SftpgoUploadEvent = z.output<typeof sftpgoUploadEventSchema>;

/**
 * Limites de l'offre appliquées à la réception (CAM-11, décision HOMNET PC-2). Le worker les
 * contrôle et signale chaque dépassement dans cette file ; l'API prévient le client et HOMNET.
 */
export const CAMERA_ALERTS_QUEUE = "camera-alerts";
export const CAMERA_ALERT_JOB_NAME = "plan-limit";

/**
 * Tolérance sur l'intervalle minimal de l'offre : l'horloge d'une caméra réglée sur
 * l'intervalle exact de l'offre dérive de quelques centaines de millisecondes.
 */
export const CAPTURE_INTERVAL_TOLERANCE = 0.1;
/** Seuil d'alerte de stockage, en part du quota de l'offre. */
export const STORAGE_ALERT_RATIO = 0.9;

export const cameraAlertSchema = z.discriminatedUnion("kind", [
  /** Images reçues plus vite que l'offre ne le permet : les images en trop sont ignorées. */
  z.object({
    kind: z.literal("RATE_LIMITED"),
    cameraId: z.string().uuid(),
    minCaptureIntervalSec: z.number().int().positive(),
  }),
  /** Image plus grande que la résolution de l'offre : refusée et isolée. */
  z.object({
    kind: z.literal("RESOLUTION_EXCEEDED"),
    cameraId: z.string().uuid(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    maxWidth: z.number().int().positive(),
    maxHeight: z.number().int().positive(),
  }),
  /** Stockage du client au seuil d'alerte ou au quota : au-delà, les images sont refusées. */
  z.object({
    kind: z.literal("STORAGE_THRESHOLD"),
    clientId: z.string().uuid(),
    usedBytes: z.number().int().nonnegative(),
    quotaBytes: z.number().int().positive(),
  }),
  /** Fichiers restés dans incoming/ au-delà du délai d'alerte : réception bloquée (CAM-12). */
  z.object({
    kind: z.literal("INCOMING_BACKLOG"),
    count: z.number().int().positive(),
    oldestAt: z.string().datetime(),
  }),
]);
export type CameraAlert = z.infer<typeof cameraAlertSchema>;

/** Fréquence maximale d'une offre en clair : « 1 image / 3 s », « 1 image / s ». */
export function captureRateLabel(minCaptureIntervalSec: number): string {
  return minCaptureIntervalSec === 1 ? "1 image / s" : `1 image / ${minCaptureIntervalSec} s`;
}

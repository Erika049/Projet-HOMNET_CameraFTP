import { z } from "zod";

/** File BullMQ des dépôts à traiter (contrôles, classement), consommée par apps/worker. */
export const INGESTION_QUEUE = "ingestion";
export const INGESTION_JOB_NAME = "process-upload";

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

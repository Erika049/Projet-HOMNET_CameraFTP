import { z } from "zod";

/** File BullMQ des dépôts à traiter (contrôles, classement), consommée par apps/worker. */
export const INGESTION_QUEUE = "ingestion";
export const INGESTION_JOB_NAME = "process-upload";

/** Dépôt réussi signalé par SFTPGo, à contrôler puis classer (étapes CAM-04 et CAM-05). */
export interface IngestionJobData {
  /** Identifiant unique de l'événement SFTPGo : sert d'identifiant de tâche (pas de doublon). */
  eventId: string;
  cameraId: string;
  transferUsername: string;
  /** Chemin du fichier vu par la caméra, depuis la racine de son compte (ex. /img.jpg). */
  virtualPath: string;
  /** Chemin du fichier sur le stockage de SFTPGo. */
  storagePath: string;
  sizeBytes: number;
  protocol: "FTP" | "SFTP";
  /** Date de réception (J0 contractuel), ISO 8601. */
  receivedAt: string;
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

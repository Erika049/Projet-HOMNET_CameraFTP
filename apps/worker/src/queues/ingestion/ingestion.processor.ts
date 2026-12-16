import {
  type AcceptedUpload,
  type ImageFormat,
  type IngestionJobData,
  incomingCameraPrefix,
  QUARANTINE_PREFIX,
  RECEPTION_DEFAULTS,
  RECEPTION_SETTINGS,
  receptionAllowedFormatsSchema,
  receptionMaxFileSizeSchema,
} from "@camera-ftp/shared";
import { createHash } from "node:crypto";
import { posix } from "node:path";
import {
  captureDateFromFilename,
  type DetectedFormat,
  inspectImage,
  plausibleCaptureDate,
} from "./image-inspection";

export type RejectedOutcome =
  | "REJECTED_FORMAT"
  | "REJECTED_SIZE"
  | "REJECTED_INVALID"
  | "REJECTED_SENDER"
  | "REJECTED_PLAN_LIMIT"
  | "DUPLICATE";

export type TransferProtocolValue = "FTP" | "FTPS" | "SFTP";

/** Caméra émettrice, son client et l'abonnement en vigueur à la date de réception. */
export type IngestionContext = {
  cameraStatus: "PENDING" | "ACTIVE" | "OFFLINE" | "SUSPENDED" | "DETACHED";
  cameraProtocol: TransferProtocolValue;
  clientStatus: "ACTIVE" | "DEACTIVATED" | "TERMINATING" | "TERMINATED" | null;
  /** Un abonnement actif (ou en période de grâce) couvre la date de réception. */
  subscriptionOpen: boolean;
};

export type ReceptionLogEntry = {
  receivedAt: Date;
  cameraId: string;
  transferUsername: string;
  filename: string;
  sizeBytes: number;
  protocol: TransferProtocolValue;
  outcome: RejectedOutcome;
  reason: string;
  quarantineKey: string | null;
};

export interface IngestionRepository {
  loadContext(cameraId: string, at: Date): Promise<IngestionContext | null>;
  /** Valeurs brutes des paramètres de réception (table settings), clé → valeur JSON. */
  readSettings(keys: string[]): Promise<Record<string, unknown>>;
  /** Image déjà reçue de cette caméra avec la même empreinte. */
  findDuplicate(cameraId: string, sha256: string): Promise<{ receivedAt: Date } | null>;
  logRejection(entry: ReceptionLogEntry): Promise<void>;
}

export interface IngestionStorage {
  /** Taille de l'objet, ou null s'il n'existe pas (déjà traité). */
  size(key: string): Promise<number | null>;
  read(key: string): Promise<Buffer>;
  copy(sourceKey: string, targetKey: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export type IngestionResult =
  | { outcome: "ACCEPTED"; upload: AcceptedUpload }
  | { outcome: RejectedOutcome; quarantineKey: string | null }
  | { outcome: "MISSING" };

/** Erreur définitive : rejouer la tâche ne changerait rien. */
export class InvalidIngestionJobError extends Error {
  override name = "InvalidIngestionJobError";
}

const FORMAT_KEYS: Record<DetectedFormat, ImageFormat> = {
  JPEG: "jpeg",
  PNG: "png",
  BMP: "bmp",
  WEBP: "webp",
};

/**
 * Contrôles à la réception (CAM-04, cahier des charges §7.2) d'un fichier déposé par une
 * caméra dans MinIO : émetteur autorisé, abonnement en vigueur, taille, image exploitable et
 * complète dans un format autorisé, doublon. Un fichier refusé est isolé en quarantaine (ou
 * supprimé s'il s'agit d'un doublon) et tracé au journal de réception ; une image acceptée
 * reste dans incoming/ pour le classement (CAM-05).
 */
export class IngestionProcessor {
  constructor(
    private readonly repository: IngestionRepository,
    private readonly storage: IngestionStorage,
  ) {}

  async process(job: IngestionJobData): Promise<IngestionResult> {
    if (
      posix.normalize(job.objectKey) !== job.objectKey ||
      !job.objectKey.startsWith(incomingCameraPrefix(job.cameraId))
    ) {
      throw new InvalidIngestionJobError("Fichier hors du dossier de dépôt de la caméra.");
    }
    const receivedAt = new Date(job.receivedAt);
    const filename = posix.basename(job.virtualPath).slice(0, 255) || "fichier";

    const actualSize = await this.storage.size(job.objectKey);
    if (actualSize === null) return { outcome: "MISSING" };

    const context = await this.repository.loadContext(job.cameraId, receivedAt);
    const protocol: TransferProtocolValue =
      job.protocol === "SFTP" ? "SFTP" : context?.cameraProtocol === "FTPS" ? "FTPS" : "FTP";
    const reject = (outcome: RejectedOutcome, reason: string) =>
      this.reject(job, { receivedAt, filename, sizeBytes: actualSize, protocol, outcome, reason });

    if (!context) return reject("REJECTED_SENDER", "Caméra inconnue.");
    if (context.cameraStatus === "SUSPENDED" || context.cameraStatus === "DETACHED") {
      return reject(
        "REJECTED_SENDER",
        `Caméra non autorisée (${context.cameraStatus === "SUSPENDED" ? "suspendue" : "désassociée"}).`,
      );
    }
    if (context.clientStatus !== "ACTIVE") {
      return reject("REJECTED_SENDER", "Client sans accès actif.");
    }
    if (!context.subscriptionOpen) {
      return reject("REJECTED_PLAN_LIMIT", "Aucun abonnement en vigueur à la date de réception.");
    }

    const settings = await this.settings();
    if (actualSize > settings.maxFileSizeBytes) {
      return reject(
        "REJECTED_SIZE",
        `Fichier de ${formatMb(actualSize)} Mo : maximum ${formatMb(settings.maxFileSizeBytes)} Mo.`,
      );
    }
    if (actualSize === 0) return reject("REJECTED_INVALID", "Fichier vide.");

    const data = await this.storage.read(job.objectKey);
    const inspection = await inspectImage(data);
    if (!inspection.ok) {
      return reject(
        inspection.reason === "UNKNOWN_FORMAT" ? "REJECTED_FORMAT" : "REJECTED_INVALID",
        inspection.detail,
      );
    }
    if (!settings.allowedFormats.includes(FORMAT_KEYS[inspection.format])) {
      return reject("REJECTED_FORMAT", `Format ${inspection.format} non autorisé.`);
    }

    const sha256 = createHash("sha256").update(data).digest("hex");
    const duplicate = await this.repository.findDuplicate(job.cameraId, sha256);
    if (duplicate) {
      // L'original est déjà conservé : la copie n'est pas isolée mais supprimée.
      await this.repository.logRejection({
        receivedAt,
        cameraId: job.cameraId,
        transferUsername: job.transferUsername,
        filename,
        sizeBytes: actualSize,
        protocol,
        outcome: "DUPLICATE",
        reason: `Image identique à celle reçue le ${duplicate.receivedAt.toISOString()}.`,
        quarantineKey: null,
      });
      await this.storage.remove(job.objectKey);
      return { outcome: "DUPLICATE", quarantineKey: null };
    }

    const capturedAt = plausibleCaptureDate(
      [inspection.exifTakenAt, captureDateFromFilename(filename)],
      receivedAt,
    );
    return {
      outcome: "ACCEPTED",
      upload: {
        objectKey: job.objectKey,
        format: inspection.format,
        width: inspection.width,
        height: inspection.height,
        sizeBytes: actualSize,
        sha256,
        capturedAt: capturedAt?.toISOString() ?? null,
      },
    };
  }

  /** Isole le fichier en quarantaine, trace le refus, puis libère le dossier de dépôt. */
  private async reject(
    job: IngestionJobData,
    entry: Omit<ReceptionLogEntry, "cameraId" | "transferUsername" | "quarantineKey">,
  ): Promise<IngestionResult> {
    const quarantineKey = quarantineKeyFor(job, entry.receivedAt, entry.filename);
    await this.storage.copy(job.objectKey, quarantineKey);
    await this.repository.logRejection({
      ...entry,
      reason: entry.reason.slice(0, 255),
      cameraId: job.cameraId,
      transferUsername: job.transferUsername,
      quarantineKey,
    });
    await this.storage.remove(job.objectKey);
    return { outcome: entry.outcome, quarantineKey };
  }

  /** Paramètres réglés dans Admin → Paramètres → Réception, valeurs par défaut si invalides. */
  private async settings(): Promise<{ maxFileSizeBytes: number; allowedFormats: ImageFormat[] }> {
    const values = await this.repository.readSettings(Object.values(RECEPTION_SETTINGS));
    const size = receptionMaxFileSizeSchema.safeParse(values[RECEPTION_SETTINGS.maxFileSizeMb]);
    const formats = receptionAllowedFormatsSchema.safeParse(
      values[RECEPTION_SETTINGS.allowedFormats],
    );
    return {
      maxFileSizeBytes: (size.success ? size.data : RECEPTION_DEFAULTS.maxFileSizeMb) * 1024 * 1024,
      allowedFormats: formats.success ? formats.data : [...RECEPTION_DEFAULTS.allowedFormats],
    };
  }
}

/** quarantine/<caméra>/AAAA/MM/JJ/<événement>_<nom>, jour de réception à Douala. */
export function quarantineKeyFor(
  job: IngestionJobData,
  receivedAt: Date,
  filename: string,
): string {
  const day = new Date(receivedAt.getTime() + 60 * 60 * 1_000).toISOString().slice(0, 10);
  const [year, month, date] = day.split("-");
  const safeName = filename.replace(/[^\w.-]/g, "_").slice(0, 120);
  return `${QUARANTINE_PREFIX}/${job.cameraId}/${year}/${month}/${date}/${job.eventId}_${safeName}`;
}

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "");
}

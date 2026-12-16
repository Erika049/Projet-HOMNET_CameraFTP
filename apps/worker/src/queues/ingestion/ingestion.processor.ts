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
  client: {
    id: string;
    status: "ACTIVE" | "DEACTIVATED" | "TERMINATING" | "TERMINATED";
    /** Espace du client dans MinIO : clients/<login>/. */
    storagePrefix: string;
  } | null;
  /**
   * Conservation de l'offre en vigueur (abonnement actif ou en période de grâce couvrant la
   * réception), ou null si aucun abonnement ne la couvre.
   */
  plan: { retentionDays: number; extendedRetentionDays: number } | null;
};

/** Image acceptée à enregistrer : dossier du jour, image, journal, caméra. */
export type AcceptedImageRecord = {
  clientId: string;
  cameraId: string;
  receivedAt: Date;
  capturedAt: Date;
  /** Jour de réception à Douala (J0), AAAA-MM-JJ. */
  day: string;
  retention: { currentUntil: Date; extendedUntil: Date | null; retentionEndsAt: Date };
  originalFilename: string;
  objectKey: string;
  format: DetectedFormat;
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  transferUsername: string;
  protocol: TransferProtocolValue;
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
  /** Une image enregistrée utilise déjà cette clé (nom de fichier déjà pris ce jour-là). */
  objectKeyInUse(objectKey: string): Promise<boolean>;
  /**
   * En une transaction : dossier du jour (créé ou complété), image, journal « accepté », date
   * de dernière image de la caméra, passage de la caméra en ACTIVE si elle était en attente ou
   * hors ligne.
   */
  recordAccepted(record: AcceptedImageRecord): Promise<{ imageId: string; dayFolderId: string }>;
}

export type IngestionOptions = {
  /** Conservation totale à compter de la réception (J97, cahier des charges §10.1). */
  retentionTotalDays: number;
};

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
 * supprimé s'il s'agit d'un doublon) et tracé au journal de réception ; une image acceptée est
 * classée chez son client (CAM-05), puis retirée de incoming/.
 */
export class IngestionProcessor {
  constructor(
    private readonly repository: IngestionRepository,
    private readonly storage: IngestionStorage,
    private readonly options: IngestionOptions = { retentionTotalDays: 97 },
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
    const client = context.client;
    if (!client || client.status !== "ACTIVE") {
      return reject("REJECTED_SENDER", "Client sans accès actif.");
    }
    const plan = context.plan;
    if (!plan) {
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

    const captured = plausibleCaptureDate(
      [inspection.exifTakenAt, captureDateFromFilename(filename)],
      receivedAt,
    );
    const capturedAt = captured ?? receivedAt;

    // Classement (CAM-05) : clients/<login>/<caméra>/AAAA/MM/JJ/<fichier>, jour de réception.
    const day = doualaDay(receivedAt);
    const objectKey = await this.targetKey(client.storagePrefix, job, day, filename);
    await this.storage.copy(job.objectKey, objectKey);
    const { imageId, dayFolderId } = await this.repository.recordAccepted({
      clientId: client.id,
      cameraId: job.cameraId,
      receivedAt,
      capturedAt,
      day,
      retention: retentionDates(day, plan, this.options.retentionTotalDays),
      originalFilename: filename,
      objectKey,
      format: inspection.format,
      width: inspection.width,
      height: inspection.height,
      sizeBytes: actualSize,
      sha256,
      transferUsername: job.transferUsername,
      protocol,
    });
    await this.storage.remove(job.objectKey);

    return {
      outcome: "ACCEPTED",
      upload: {
        imageId,
        dayFolderId,
        objectKey,
        format: inspection.format,
        width: inspection.width,
        height: inspection.height,
        sizeBytes: actualSize,
        sha256,
        capturedAt: capturedAt.toISOString(),
        capturedAtReliable: captured !== null,
      },
    };
  }

  /**
   * Clé définitive. Si une autre image du jour porte déjà ce nom, l'identifiant de l'événement
   * est ajouté ; sinon la clé est réutilisée (tâche rejouée après une copie déjà faite).
   */
  private async targetKey(
    storagePrefix: string,
    job: IngestionJobData,
    day: string,
    filename: string,
  ): Promise<string> {
    const folder = storagePrefix.endsWith("/") ? storagePrefix : `${storagePrefix}/`;
    const prefix = `${folder}${job.cameraId}/${day.replaceAll("-", "/")}/`;
    const safeName = filename.replace(/[^\w.-]/g, "_").slice(0, 150);
    const key = prefix + safeName;
    if (!(await this.repository.objectKeyInUse(key))) return key;
    const dot = safeName.lastIndexOf(".");
    const [base, ext] = dot > 0 ? [safeName.slice(0, dot), safeName.slice(dot)] : [safeName, ""];
    return `${prefix}${base}_${job.eventId}${ext}`;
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

const DAY_MS = 24 * 60 * 60 * 1_000;
/** Douala : UTC+1 toute l'année (pas d'heure d'été). */
const DOUALA_OFFSET_MS = 60 * 60 * 1_000;

/** Jour calendaire à Douala (AAAA-MM-JJ) : J0 de la conservation. */
export function doualaDay(at: Date): string {
  return new Date(at.getTime() + DOUALA_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Échéances de conservation d'un dossier du jour J0 (cahier des charges §10.2) : accès courant
 * jusqu'à la fin de J7 (durée de l'offre), conservation étendue jusqu'à la fin de J37 avec
 * l'option Premium, fin de conservation à la fin de J97. Bornes à minuit, heure de Douala.
 */
export function retentionDates(
  day: string,
  plan: { retentionDays: number; extendedRetentionDays: number },
  totalDays: number,
): { currentUntil: Date; extendedUntil: Date | null; retentionEndsAt: Date } {
  const start = Date.parse(`${day}T00:00:00.000Z`) - DOUALA_OFFSET_MS;
  const endOf = (dayNumber: number) => new Date(start + (dayNumber + 1) * DAY_MS);
  const extended = plan.retentionDays + plan.extendedRetentionDays;
  return {
    currentUntil: endOf(plan.retentionDays),
    extendedUntil: plan.extendedRetentionDays > 0 ? endOf(extended) : null,
    retentionEndsAt: endOf(Math.max(totalDays, extended)),
  };
}

/** quarantine/<caméra>/AAAA/MM/JJ/<événement>_<nom>, jour de réception à Douala. */
export function quarantineKeyFor(
  job: IngestionJobData,
  receivedAt: Date,
  filename: string,
): string {
  const day = doualaDay(receivedAt).replaceAll("-", "/");
  const safeName = filename.replace(/[^\w.-]/g, "_").slice(0, 120);
  return `${QUARANTINE_PREFIX}/${job.cameraId}/${day}/${job.eventId}_${safeName}`;
}

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "");
}

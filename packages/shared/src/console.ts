import { z } from "zod";
import type { CameraStatus } from "./camera";
import type { ClientStatus } from "./identity";
import type { VideoStatus } from "./video";

// -----------------------------------------------------------------------------
// Console d'administration : archivage, offres, demandes, supervision, paramètres
// -----------------------------------------------------------------------------

export const ARCHIVE_VISIBILITIES = ["VISIBLE", "HIDDEN", "ARCHIVED"] as const;
export type ArchiveVisibility = (typeof ARCHIVE_VISIBILITIES)[number];

export const ARCHIVE_VISIBILITY_ACTIONS = ["HIDE", "SHOW", "ARCHIVE", "RESTORE"] as const;
export type ArchiveVisibilityAction = (typeof ARCHIVE_VISIBILITY_ACTIONS)[number];

export const archiveVisibilityActionSchema = z.object({
  action: z.enum(ARCHIVE_VISIBILITY_ACTIONS),
});
export type ArchiveVisibilityActionInput = z.infer<typeof archiveVisibilityActionSchema>;

export const RETENTION_STAGES = [
  "CURRENT",
  "EXTENDED",
  "END_OF_RETENTION",
  "GRACE",
  "DELETED",
] as const;
export type RetentionStage = (typeof RETENTION_STAGES)[number];

export interface ArchiveFolder {
  id: string;
  clientId: string;
  clientName: string | null;
  cameraId: string;
  cameraName: string | null;
  day: string;
  imageCount: number;
  totalBytes: number;
  visibility: ArchiveVisibility;
  retentionStage: RetentionStage;
  currentUntil: string;
  extendedUntil: string | null;
  retentionEndsAt: string;
  graceEndsAt: string | null;
  /** Une protection des preuves active couvre ce dossier. */
  evidenceProtected: boolean;
}

export interface ArchiveFolderPage {
  items: ArchiveFolder[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ArchiveFolderQuery {
  page?: number;
  limit?: number;
  clientId?: string;
  cameraId?: string;
  stage?: RetentionStage;
  visibility?: ArchiveVisibility;
  expiringWithinDays?: number;
  from?: string;
  to?: string;
}

// --- Offres ------------------------------------------------------------------

export interface PlanSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  isCustom: boolean;
  maxCameras: number | null;
  minCaptureIntervalSec: number;
  maxImageWidth: number | null;
  maxImageHeight: number | null;
  retentionDays: number;
  extendedRetentionDays: number;
  storageQuotaBytes: number | null;
  maxConcurrentVideoJobs: number;
  maxVideoPeriodHours: number;
  maxStoredVideos: number | null;
  maxExportsPerMonth: number | null;
  supportChannels: string[];
  validityDays: number | null;
  clientCount: number;
}

export const planUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
  maxCameras: z.number().int().min(0).nullable().optional(),
  minCaptureIntervalSec: z.number().int().min(1).max(3600).optional(),
  maxImageWidth: z.number().int().min(320).max(7680).nullable().optional(),
  maxImageHeight: z.number().int().min(240).max(4320).nullable().optional(),
  retentionDays: z.number().int().min(1).max(365).optional(),
  extendedRetentionDays: z.number().int().min(0).max(365).optional(),
  storageQuotaBytes: z.number().int().min(0).nullable().optional(),
  maxConcurrentVideoJobs: z.number().int().min(1).max(16).optional(),
  maxVideoPeriodHours: z.number().int().min(1).max(720).optional(),
  maxStoredVideos: z.number().int().min(0).nullable().optional(),
  maxExportsPerMonth: z.number().int().min(0).nullable().optional(),
  validityDays: z.number().int().min(1).max(3650).nullable().optional(),
});
export type PlanUpdateInput = z.infer<typeof planUpdateSchema>;

export const planCreateSchema = planUpdateSchema.extend({
  code: z.string().trim().min(2).max(30),
  name: z.string().trim().min(1).max(80),
  isCustom: z.boolean().optional(),
});
export type PlanCreateInput = z.infer<typeof planCreateSchema>;

// --- Demandes (exports + protections des preuves) ------------------------------

export const DEMANDE_KINDS = ["EXPORT", "EVIDENCE"] as const;
export type DemandeKind = (typeof DEMANDE_KINDS)[number];

export const EXPORT_STATUSES = [
  "REQUESTED",
  "APPROVED",
  "REJECTED",
  "PROCESSING",
  "READY",
  "EXPIRED",
  "FAILED",
] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

export const EVIDENCE_STATUSES = ["REQUESTED", "ACTIVE", "REJECTED", "EXPIRED", "LIFTED"] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

export interface DemandeItem {
  id: string;
  kind: DemandeKind;
  clientId: string;
  clientName: string | null;
  cameraId: string | null;
  cameraName: string | null;
  /** Libellé de la portée : nom de caméra ou « Toutes les caméras ». */
  scopeLabel: string;
  periodStart: string;
  periodEnd: string;
  receivedAt: string;
  status: string;
  /** Détail affiché dans la colonne de droite (demandeur, motif, disponibilité…). */
  detailLines: { label: string; value: string }[];
  incidentReference: string | null;
  reason: string | null;
  /** Protection des preuves : renouvellement demandé par le client en attente de décision. */
  renewalRequested?: boolean;
}

export interface DemandePage {
  items: DemandeItem[];
  total: number;
  page: number;
  limit: number;
  counts: { pending: number; ongoing: number; history: number };
}

export interface DemandeQuery {
  kind?: DemandeKind;
  status?: string;
  /** Onglet de la page Demandes : demande, en cours ou historique. */
  tab?: "pending" | "ongoing" | "history";
  page?: number;
  limit?: number;
}

export const demandeActionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type DemandeActionInput = z.infer<typeof demandeActionSchema>;

/** Validation d'une Protection des preuves : durée fixée par HOMNET, statut de paiement. */
export const evidenceValidateSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  protectedDays: z.number().int().min(1).max(3650).default(30),
  isPaid: z.boolean().default(false),
});
export type EvidenceValidateInput = z.infer<typeof evidenceValidateSchema>;

/** Renouvellement d'une protection active : prolongation en jours. */
export const evidenceRenewSchema = z.object({
  protectedDays: z.number().int().min(1).max(3650).default(30),
});
export type EvidenceRenewInput = z.infer<typeof evidenceRenewSchema>;

/** Levée anticipée d'une protection : motif obligatoire. */
export const evidenceLiftSchema = z.object({
  reason: z.string().trim().min(1).max(500),
});
export type EvidenceLiftInput = z.infer<typeof evidenceLiftSchema>;

// --- Supervision ---------------------------------------------------------------

export interface SupervisionCamera {
  id: string;
  name: string;
  clientName: string | null;
  lastImageAt: string | null;
  captureIntervalSeconds: number;
  offlineSince: string | null;
}

export interface SupervisionResponse {
  generatedAt: string;
  imagesPerSecond: { value: number; averageSeconds: number };
  rejected24h: { count: number; ratio: number };
  rejectedByReason: { reason: string; count: number }[];
  videoQueue: { pending: number; processing: number; failed24h: number };
  storage: { usedBytes: number; quotaBytes: number | null; percent: number | null };
  services: { name: string; detail: string; status: "OK" | "DEGRADED" | "DOWN" }[];
  incidents: { type: string; label: string; clientName: string | null; since: string | null }[];
  offlineCameras: SupervisionCamera[];
}

// --- Historique des interruptions (CAM-08, cahier des charges §11.4) ------------

export const INTERRUPTION_PERIODS = ["24h", "7d", "30d", "90d"] as const;
export type InterruptionPeriod = (typeof INTERRUPTION_PERIODS)[number];

export const interruptionQuerySchema = z.object({
  cameraId: z.uuid("Caméra inconnue.").optional(),
  period: z.enum(INTERRUPTION_PERIODS, "Période inconnue.").default("7d"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export interface InterruptionQuery {
  cameraId?: string;
  period?: InterruptionPeriod;
  page?: number;
  limit?: number;
}

/** Période pendant laquelle une caméra n'a pas transmis d'images (état « hors ligne »). */
export interface CameraInterruption {
  id: string;
  cameraId: string;
  cameraName: string;
  clientName: string | null;
  /** Dernière image reçue avant l'interruption. */
  startedAt: string;
  /** Image de reprise, ou changement d'état (suspension…) ; null si en cours ou non enregistrée. */
  endedAt: string | null;
  ongoing: boolean;
  endReason: string | null;
}

export interface CameraInterruptionPage {
  items: CameraInterruption[];
  total: number;
  page: number;
  limit: number;
}

// --- Tableau de bord ------------------------------------------------------------

export interface DashboardResponse {
  clients: { active: number; total: number };
  cameras: { total: number; active: number; pending: number; offline: number; clientCount: number };
  images24h: number;
  storageBytes: number;
  imagesPerDay: { date: string; count: number }[];
  toProcess: {
    pendingExports: number;
    evidenceToValidate: number;
    foldersEndingRetention: number;
    expiringSubscriptions: number;
    failedVideoJobs24h: number;
  };
  offers: { planCode: string; planName: string; clients: number }[];
  offlineCameras: SupervisionCamera[];
}

// --- Paramètres ------------------------------------------------------------------

export interface SettingItem {
  key: string;
  value: unknown;
  description: string | null;
  updatedAt: string;
  /** Avertissement non bloquant après une mise à jour (ex. application partielle). */
  warning?: string;
}

export const settingUpdateSchema = z.object({
  value: z.unknown(),
});
export type SettingUpdateInput = z.infer<typeof settingUpdateSchema>;

// --- Réception des images (CAM-10, docs/security.md §6, ADR-0007) --------------------

/** Formats d'image reconnus : JPEG et PNG obligatoires, BMP et WebP activables. */
export const IMAGE_FORMATS = ["jpeg", "png", "bmp", "webp"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];
export const MANDATORY_IMAGE_FORMATS: readonly ImageFormat[] = ["jpeg", "png"];
export const IMAGE_FORMAT_LABELS: Record<ImageFormat, string> = {
  jpeg: "JPEG",
  png: "PNG",
  bmp: "BMP",
  webp: "WebP",
};

export const RECEPTION_SETTINGS = {
  maxFileSizeMb: "reception.max_file_size_mb",
  allowedFormats: "reception.allowed_formats",
} as const;

export const RECEPTION_DEFAULTS = {
  maxFileSizeMb: 5,
  allowedFormats: [...MANDATORY_IMAGE_FORMATS] as ImageFormat[],
};

/** Bornes de la taille maximale d'une image, en mégaoctets (Mo = 1 048 576 octets). */
export const RECEPTION_MAX_FILE_SIZE_MB = { min: 1, max: 20 } as const;

export const receptionMaxFileSizeSchema = z
  .number("Taille invalide.")
  .int("Nombre entier de Mo.")
  .min(RECEPTION_MAX_FILE_SIZE_MB.min, `Au moins ${RECEPTION_MAX_FILE_SIZE_MB.min} Mo.`)
  .max(RECEPTION_MAX_FILE_SIZE_MB.max, `${RECEPTION_MAX_FILE_SIZE_MB.max} Mo au plus.`);

export const receptionAllowedFormatsSchema = z
  .array(z.enum(IMAGE_FORMATS, "Format inconnu."))
  .refine((list) => new Set(list).size === list.length, "Format en double.")
  .refine(
    (list) => MANDATORY_IMAGE_FORMATS.every((f) => list.includes(f)),
    "JPEG et PNG sont obligatoires.",
  );

/**
 * Détection d'inactivité (CAM-06, cahier des charges §6.5) : une caméra active passe « hors
 * ligne » quand elle n'a envoyé aucune image depuis un délai calculé sur SA fréquence de
 * capture (N captures manquées), jamais inférieur à un minimum pour absorber les retards
 * ordinaires du réseau.
 */
export const CAMERA_ACTIVITY_SETTINGS = {
  offlineMissedCaptures: "cameras.offline_missed_captures",
  offlineMinMinutes: "cameras.offline_min_minutes",
} as const;

export const CAMERA_ACTIVITY_DEFAULTS = { offlineMissedCaptures: 3, offlineMinMinutes: 10 };
export const CAMERA_OFFLINE_MISSED_CAPTURES = { min: 2, max: 100 } as const;
export const CAMERA_OFFLINE_MIN_MINUTES = { min: 1, max: 1440 } as const;

export const cameraOfflineMissedCapturesSchema = z
  .number("Nombre invalide.")
  .int("Nombre entier.")
  .min(CAMERA_OFFLINE_MISSED_CAPTURES.min, `Au moins ${CAMERA_OFFLINE_MISSED_CAPTURES.min}.`)
  .max(CAMERA_OFFLINE_MISSED_CAPTURES.max, `${CAMERA_OFFLINE_MISSED_CAPTURES.max} au plus.`);

export const cameraOfflineMinMinutesSchema = z
  .number("Durée invalide.")
  .int("Nombre entier de minutes.")
  .min(CAMERA_OFFLINE_MIN_MINUTES.min, `Au moins ${CAMERA_OFFLINE_MIN_MINUTES.min} minute.`)
  .max(CAMERA_OFFLINE_MIN_MINUTES.max, `${CAMERA_OFFLINE_MIN_MINUTES.max} minutes (24 h) au plus.`);

/** Délai sans image, en secondes, au-delà duquel une caméra est considérée hors ligne. */
export function cameraOfflineDelaySeconds(
  captureIntervalSeconds: number,
  settings: { offlineMissedCaptures: number; offlineMinMinutes: number },
): number {
  return Math.max(
    settings.offlineMissedCaptures * Math.max(1, captureIntervalSeconds),
    settings.offlineMinMinutes * 60,
  );
}

/**
 * Validation serveur par clé : un paramètre listé ici est refusé s'il ne respecte pas son
 * schéma. Les autres clés restent libres (valeurs choisies dans des listes fermées à l'écran).
 */
export const SETTING_VALUE_SCHEMAS: Record<string, z.ZodType> = {
  [RECEPTION_SETTINGS.maxFileSizeMb]: receptionMaxFileSizeSchema,
  [RECEPTION_SETTINGS.allowedFormats]: receptionAllowedFormatsSchema,
  [CAMERA_ACTIVITY_SETTINGS.offlineMissedCaptures]: cameraOfflineMissedCapturesSchema,
  [CAMERA_ACTIVITY_SETTINGS.offlineMinMinutes]: cameraOfflineMinMinutesSchema,
};

// --- Dépassements de quotas (ABO-03, §13.4) --------------------------------------

export const QUOTA_METRICS = ["CAMERAS", "STORAGE", "VIDEOS", "EXPORTS"] as const;
export type QuotaMetric = (typeof QUOTA_METRICS)[number];

export const QUOTA_METRIC_LABELS: Record<QuotaMetric, string> = {
  CAMERAS: "Nombre de caméras",
  STORAGE: "Stockage",
  VIDEOS: "Vidéos stockées",
  EXPORTS: "Exports par mois",
};

export interface QuotaExceedance {
  clientId: string;
  clientName: string;
  planName: string;
  metric: QuotaMetric;
  used: number;
  limit: number;
}

export interface QuotaReport {
  checkedAt: string;
  clientsChecked: number;
  exceedances: QuotaExceedance[];
}

// --- Suppression définitive d'un dossier (CON-04, §10.7) --------------------------

export interface FolderDeletionCheck {
  folderId: string;
  canDelete: boolean;
  /** Motifs bloquants : exports en cours, protection des preuves active, déjà supprimé. */
  blockers: string[];
  /** La période de conservation n'est pas échue : un motif de dérogation est exigé. */
  retentionOver: boolean;
  imageCount: number;
  totalBytes: number;
}

export const folderPurgeSchema = z.object({
  /** Motif obligatoire quand la conservation n'est pas échue (dérogation tracée). */
  overrideReason: z.string().trim().min(3).max(500).optional(),
});
export type FolderPurgeInput = z.infer<typeof folderPurgeSchema>;

// --- Recherche globale et volumes client (ADM-03, §11.3, §15.2) -------------------

export interface GlobalSearchClient {
  id: string;
  code: string;
  companyName: string;
  contactName: string | null;
  email: string;
  phone: string;
  login: string;
  status: ClientStatus;
}

export interface GlobalSearchCamera {
  id: string;
  name: string;
  serialNumber: string;
  clientName: string | null;
  status: CameraStatus;
  lastImageAt: string | null;
}

export interface GlobalSearchFolder {
  id: string;
  clientName: string | null;
  cameraName: string | null;
  /** Jour du dossier au format AAAA-MM-JJ. */
  day: string;
  imageCount: number;
  totalBytes: number;
}

export interface GlobalSearchRequest {
  id: string;
  kind: DemandeKind;
  clientName: string | null;
  cameraName: string | null;
  status: string;
  periodStart: string;
  periodEnd: string;
}

export interface GlobalSearchVideo {
  id: string;
  name: string;
  clientId: string | null;
  clientName: string | null;
  cameraName: string | null;
  status: VideoStatus;
  periodStart: string;
  periodEnd: string;
}

/** Résultats groupés de la recherche globale de la console ; chaque groupe est filtré par les droits de l'utilisateur. */
export interface GlobalSearchResults {
  clients: GlobalSearchClient[];
  cameras: GlobalSearchCamera[];
  folders: GlobalSearchFolder[];
  requests: GlobalSearchRequest[];
  videos: GlobalSearchVideo[];
}

/** Volumes conservés d'un client pour sa fiche consolidée (§11.3). */
export interface ClientStorageSummary {
  storageBytes: number;
  imageCount: number;
  folderCount: number;
}

import { z } from "zod";
import { SORT_ORDERS, sortSchema, type SortOrder } from "./sorting";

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

/** Colonnes triables de la console d'archivage (PH-14). */
export const ARCHIVE_SORT_FIELDS = [
  "day",
  "client",
  "camera",
  "imageCount",
  "totalBytes",
  "visibility",
  "retentionEndsAt",
] as const;
export type ArchiveSortField = (typeof ARCHIVE_SORT_FIELDS)[number];
export const archiveSortSchema = sortSchema(ARCHIVE_SORT_FIELDS, {
  sort: "retentionEndsAt",
  order: "asc",
});

export interface ArchiveFolderQuery {
  sort?: ArchiveSortField;
  order?: SortOrder;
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

/**
 * Unité de stockage de la plateforme : 1 Go = 1 024 Mo = 1 073 741 824 octets (unités binaires).
 * Elle sert partout : saisie des offres, quota appliqué à la réception, affichages et alertes,
 * comme la taille maximale d'une image (1 Mo = 1 048 576 octets).
 */
export const BYTES_PER_GO = 1024 ** 3;

/** Go saisis → octets enregistrés (arrondis à l'octet). */
export function goToBytes(go: number): number {
  return Math.round(go * BYTES_PER_GO);
}

/** Octets enregistrés → Go affichés dans un formulaire. */
export function bytesToGo(bytes: number): number {
  return bytes / BYTES_PER_GO;
}

const STORAGE_UNITS = ["o", "Ko", "Mo", "Go", "To", "Po"] as const;

/**
 * « 5 Go », « 4,8 Go », « 512 Mo », « 1,5 To » : une décimale au plus, unités binaires
 * (`BYTES_PER_GO`). Format commun aux messages et notifications produits par le serveur.
 */
export function formatStorageSize(bytes: number): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < STORAGE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = value.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  return `${rounded} ${STORAGE_UNITS[unit]}`;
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
export const DEMANDE_KIND_LABELS: Record<DemandeKind, string> = {
  EXPORT: "Export",
  EVIDENCE: "Preuves",
};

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
  /** Protection des preuves (kind EVIDENCE) : durée, paiement et renouvellement ; null sinon. */
  evidence: DemandeEvidence | null;
  /** Export d'archive (kind EXPORT) : origine et archive générée ; null sinon. */
  export: DemandeExport | null;
}

// --- Exports d'archives (CON-05, cahier des charges §10.6, PC-9) -------------------

/** Durée pendant laquelle une archive générée reste téléchargeable (décision du 2026-12-31). */
export const EXPORT_DOWNLOAD_DAYS = 7;
/** Fenêtre d'export après expiration d'un abonnement (PC-9). */
export const EXPORT_WINDOW_AFTER_EXPIRATION_DAYS = 90;
/** Période maximale d'un export, en jours (images conservées 97 jours au plus). */
export const EXPORT_MAX_PERIOD_DAYS = 90;

export const EXPORT_ORIGINS = [
  "CLIENT_REQUEST",
  "ADMIN",
  "TERMINATION",
  "EXPIRATION",
  "OWNERSHIP_TRANSFER",
] as const;
export type ExportOrigin = (typeof EXPORT_ORIGINS)[number];

export const EXPORT_ORIGIN_LABELS: Record<ExportOrigin, string> = {
  CLIENT_REQUEST: "Demande du client",
  ADMIN: "Créé par HOMNET",
  TERMINATION: "Après résiliation (30 jours)",
  EXPIRATION: "Après expiration (90 jours)",
  OWNERSHIP_TRANSFER: "Caméra transférée",
};

export interface DemandeExport {
  origin: ExportOrigin;
  originLabel: string;
  readyAt: string | null;
  downloadUntil: string | null;
  sizeBytes: number | null;
  /** Archive prête et non expirée : téléchargeable depuis la console. */
  downloadable: boolean;
  failureReason: string | null;
}

/** Création d'un export par HOMNET pour un client (PC-9), validé d'office. */
export const adminExportCreateSchema = z
  .object({
    clientId: z.uuid("Client requis."),
    cameraId: z.uuid("Caméra invalide.").nullable(),
    from: z.iso.datetime({ offset: true, error: "Date de début invalide." }),
    to: z.iso.datetime({ offset: true, error: "Date de fin invalide." }),
    reason: z
      .string()
      .trim()
      .min(5, "Précisez le motif (5 caractères au moins).")
      .max(500, "500 caractères au plus."),
  })
  .superRefine((input, ctx) => {
    const from = Date.parse(input.from);
    const to = Date.parse(input.to);
    if (to <= from) {
      ctx.addIssue({ code: "custom", path: ["to"], message: "La fin doit suivre le début." });
    } else if (to - from > EXPORT_MAX_PERIOD_DAYS * 86_400_000) {
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: `La période ne peut pas dépasser ${EXPORT_MAX_PERIOD_DAYS} jours.`,
      });
    }
  });
export type AdminExportCreateInput = z.infer<typeof adminExportCreateSchema>;

export interface DemandeEvidence {
  protectedUntil: string | null;
  /** Paiement reçu (PC-8 : sans paiement en ligne, marqué par l'administrateur). */
  isPaid: boolean;
  renewalRequested: boolean;
  renewalCount: number;
  validatedBy: string | null;
  liftedAt: string | null;
}

export interface DemandePage {
  items: DemandeItem[];
  total: number;
  page: number;
  limit: number;
  counts: { pending: number; ongoing: number; history: number };
}

/** Colonnes triables de la page Demandes (PH-14). */
export const DEMANDE_SORT_FIELDS = ["kind", "client", "period", "receivedAt"] as const;
export type DemandeSortField = (typeof DEMANDE_SORT_FIELDS)[number];
export const demandeSortSchema = sortSchema(DEMANDE_SORT_FIELDS, {
  sort: "receivedAt",
  order: "desc",
});

export interface DemandeQuery {
  sort?: DemandeSortField;
  order?: SortOrder;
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

/** Durée de protection décidée par HOMNET à la validation ou au renouvellement (PC-8). */
export const EVIDENCE_MAX_DURATION_DAYS = 3650;
const evidenceDurationSchema = z.coerce
  .number({ error: "Durée requise." })
  .int("Nombre de jours entier.")
  .min(1, "Au moins 1 jour.")
  .max(EVIDENCE_MAX_DURATION_DAYS, `Au plus ${EVIDENCE_MAX_DURATION_DAYS} jours.`);

/**
 * Validation d'une protection : durée, et paiement déjà reçu ou non. Non payée, la protection
 * est active à titre provisoire et peut être levée si le client ne paie pas (PC-8).
 */
export const evidenceValidateSchema = z.object({
  durationDays: evidenceDurationSchema,
  paid: z.boolean().default(false),
});
export type EvidenceValidateInput = z.input<typeof evidenceValidateSchema>;

export const evidenceRenewalSchema = z.object({ durationDays: evidenceDurationSchema });
export type EvidenceRenewalInput = z.input<typeof evidenceRenewalSchema>;

/** Levée d'une protection ou refus d'un renouvellement : motif obligatoire (§12.3). */
export const evidenceReasonSchema = z.object({
  reason: z.string().trim().min(3, "Motif requis.").max(255),
});
export type EvidenceReasonInput = z.input<typeof evidenceReasonSchema>;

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

/** Colonnes triables de l'historique des interruptions (PH-14). */
export const INTERRUPTION_SORT_FIELDS = [
  "camera",
  "startedAt",
  "endedAt",
  "duration",
  "missedImages",
  "status",
] as const;
export type InterruptionSortField = (typeof INTERRUPTION_SORT_FIELDS)[number];

export const interruptionQuerySchema = sortSchema(INTERRUPTION_SORT_FIELDS, {
  sort: "startedAt",
  order: "desc",
}).extend({
  cameraId: z.uuid("Caméra inconnue.").optional(),
  period: z.enum(INTERRUPTION_PERIODS, "Période inconnue.").default("7d"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export interface InterruptionQuery {
  sort?: InterruptionSortField;
  order?: SortOrder;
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
  /** Fréquence de capture configurée de la caméra, en secondes. */
  captureIntervalSeconds: number;
  /**
   * Images non reçues pendant l'interruption (CAM-12), estimées d'après la fréquence configurée
   * (jusqu'à maintenant si elle est en cours) ; null si la fin n'est pas enregistrée.
   */
  estimatedMissedImages: number | null;
}

/**
 * Images attendues et non reçues entre la dernière image et la fin d'une interruption (§15.4 :
 * la perte n'est pas silencieuse). Une interruption close par une image de reprise compte cette
 * image comme reçue (l'arrondi absorbe l'écart de quelques secondes entre deux envois) ; une
 * interruption close autrement (suspension…) ou en cours ne compte que les captures échues.
 */
export function estimateMissedImages(input: {
  startedAt: Date;
  /** Fin de l'interruption, ou maintenant si elle est en cours. */
  endedAt: Date;
  /** L'interruption se termine par la réception d'une image. */
  endedByImage: boolean;
  captureIntervalSeconds: number;
}): number {
  const intervalMs = Math.max(1, input.captureIntervalSeconds) * 1_000;
  const elapsed = (input.endedAt.getTime() - input.startedAt.getTime()) / intervalMs;
  return Math.max(0, input.endedByImage ? Math.round(elapsed) - 1 : Math.floor(elapsed));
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
  quarantineRetentionDays: "reception.quarantine_retention_days",
} as const;

export const RECEPTION_DEFAULTS = {
  maxFileSizeMb: 5,
  allowedFormats: [...MANDATORY_IMAGE_FORMATS] as ImageFormat[],
  quarantineRetentionDays: 30,
};

/**
 * Conservation des fichiers refusés en quarantaine, en jours : le temps du diagnostic par
 * HOMNET (§11), puis suppression automatique. Le journal de réception, lui, est conservé.
 */
export const RECEPTION_QUARANTINE_RETENTION_DAYS = { min: 1, max: 365 } as const;

export const receptionQuarantineRetentionSchema = z
  .number("Durée invalide.")
  .int("Nombre entier de jours.")
  .min(
    RECEPTION_QUARANTINE_RETENTION_DAYS.min,
    `Au moins ${RECEPTION_QUARANTINE_RETENTION_DAYS.min} jour.`,
  )
  .max(
    RECEPTION_QUARANTINE_RETENTION_DAYS.max,
    `${RECEPTION_QUARANTINE_RETENTION_DAYS.max} jours au plus.`,
  );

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

// --- Conservation (CON-03, cahier des charges §10.3) -----------------------------

export const RETENTION_SETTINGS = {
  compressionQuality: "retention.compression_quality",
  gracePeriodDays: "retention.grace_period_days",
  autoArchive: "retention.auto_archive",
  checkPendingRequests: "retention.check_pending_requests",
} as const;

/**
 * Archivage automatique d'un dossier (visibilité « Archivé », CDC §10.4) par le moteur de
 * conservation : à sa sortie de l'accès client, à son entrée dans le délai de grâce, ou jamais.
 */
export const RETENTION_AUTO_ARCHIVE_MODES = ["end_of_retention", "grace_end", "never"] as const;
export type RetentionAutoArchiveMode = (typeof RETENTION_AUTO_ARCHIVE_MODES)[number];

/** Délais de grâce proposés, inclus dans les 97 jours de conservation (PC-1, PC-7 : 30). */
export const RETENTION_GRACE_PERIOD_OPTIONS = [7, 15, 30] as const;

export const RETENTION_DEFAULTS = {
  compressionQuality: 60,
  gracePeriodDays: 30,
  autoArchive: "end_of_retention" as RetentionAutoArchiveMode,
  checkPendingRequests: true,
};

export const retentionGracePeriodSchema = z
  .number("Délai invalide.")
  .refine(
    (days) => (RETENTION_GRACE_PERIOD_OPTIONS as readonly number[]).includes(days),
    `Délai de grâce : ${RETENTION_GRACE_PERIOD_OPTIONS.join(", ")} jours.`,
  );

export const retentionAutoArchiveSchema = z.enum(
  RETENTION_AUTO_ARCHIVE_MODES,
  "Mode d'archivage inconnu.",
);

export const retentionCheckPendingRequestsSchema = z.boolean("Valeur invalide.");

/**
 * Qualité JPEG de la copie compressée qui remplace l'original quand un dossier sort de l'accès
 * du client (la résolution est conservée). En dessous de 30 les détails deviennent illisibles,
 * au-dessus de 90 le gain de stockage devient négligeable.
 */
export const RETENTION_COMPRESSION_QUALITY = { min: 30, max: 90 } as const;

export const retentionCompressionQualitySchema = z
  .number("Qualité invalide.")
  .int("Nombre entier.")
  .min(RETENTION_COMPRESSION_QUALITY.min, `Au moins ${RETENTION_COMPRESSION_QUALITY.min}.`)
  .max(RETENTION_COMPRESSION_QUALITY.max, `${RETENTION_COMPRESSION_QUALITY.max} au plus.`);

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
  [RECEPTION_SETTINGS.quarantineRetentionDays]: receptionQuarantineRetentionSchema,
  [CAMERA_ACTIVITY_SETTINGS.offlineMissedCaptures]: cameraOfflineMissedCapturesSchema,
  [CAMERA_ACTIVITY_SETTINGS.offlineMinMinutes]: cameraOfflineMinMinutesSchema,
  [RETENTION_SETTINGS.compressionQuality]: retentionCompressionQualitySchema,
  [RETENTION_SETTINGS.gracePeriodDays]: retentionGracePeriodSchema,
  [RETENTION_SETTINGS.autoArchive]: retentionAutoArchiveSchema,
  [RETENTION_SETTINGS.checkPendingRequests]: retentionCheckPendingRequestsSchema,
};

// --- Recherche globale (ADM-03, §11.3) ------------------------------------------

export const globalSearchQuerySchema = z.object({
  q: z.string().trim().min(2, "Au moins 2 caractères.").max(100),
});
export type GlobalSearchQuery = z.infer<typeof globalSearchQuerySchema>;

/** Nombre maximal de résultats par catégorie : la recherche oriente vers l'écran détaillé. */
export const GLOBAL_SEARCH_LIMIT = 5;

export interface GlobalSearchClient {
  id: string;
  code: string;
  name: string;
  login: string;
  status: string;
}
export interface GlobalSearchCamera {
  id: string;
  name: string;
  serialNumber: string;
  clientName: string | null;
  status: string;
}
export interface GlobalSearchFolder {
  id: string;
  /** Jour du dossier, AAAA-MM-JJ. */
  day: string;
  clientId: string;
  clientName: string;
  cameraId: string;
  cameraName: string;
  imageCount: number;
  visibility: string;
}
export interface GlobalSearchImage {
  id: string;
  originalFilename: string;
  capturedAt: string;
  clientId: string;
  clientName: string;
  cameraId: string;
  cameraName: string;
}
export interface GlobalSearchVideo {
  id: string;
  name: string;
  status: string;
  clientId: string;
  clientName: string;
  cameraName: string;
  createdAt: string;
}
export interface GlobalSearchRequest {
  id: string;
  kind: DemandeKind;
  clientName: string;
  cameraName: string | null;
  status: string;
  receivedAt: string;
  /** Onglet de la page Demandes où se trouve la demande. */
  tab: "pending" | "ongoing" | "history";
}

/**
 * Résultats groupés ; une catégorie vaut null quand le profil n'a pas le droit de la consulter
 * (elle n'est alors ni cherchée ni affichée).
 */
export interface GlobalSearchResult {
  q: string;
  clients: GlobalSearchClient[] | null;
  cameras: GlobalSearchCamera[] | null;
  folders: GlobalSearchFolder[] | null;
  images: GlobalSearchImage[] | null;
  videos: GlobalSearchVideo[] | null;
  requests: GlobalSearchRequest[] | null;
}

// --- Journal des incidents (ADM-04, cahier des charges §11.5) -------------------

export const INCIDENT_CATEGORIES = [
  "RECEPTION",
  "VIDEO",
  "EXPORT",
  "ARCHIVE",
  "NOTIFICATION",
] as const;
export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

export const INCIDENT_CATEGORY_LABELS: Record<IncidentCategory, string> = {
  RECEPTION: "Fichier refusé",
  VIDEO: "Échec de génération",
  EXPORT: "Export non abouti",
  ARCHIVE: "Anomalie d'archivage",
  NOTIFICATION: "Notification non envoyée",
};

export const incidentQuerySchema = z.object({
  /** Tri par date (PH-14) : les sources fusionnées ne permettent qu'un tri chronologique. */
  order: z.enum(SORT_ORDERS, "Ordre de tri invalide.").default("desc"),
  category: z.enum(INCIDENT_CATEGORIES, "Catégorie inconnue.").optional(),
  period: z.enum(INTERRUPTION_PERIODS, "Période inconnue.").default("7d"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
export interface IncidentQuery {
  order?: SortOrder;
  category?: IncidentCategory;
  period?: InterruptionPeriod;
  page?: number;
  limit?: number;
}

export interface IncidentItem {
  /** Identifiant unique dans le journal : catégorie + identifiant de la source. */
  id: string;
  category: IncidentCategory;
  occurredAt: string;
  /** Élément concerné : fichier, vidéo, dossier, export… */
  title: string;
  /** Informations de diagnostic : motif, code d'erreur, clé de quarantaine… */
  detail: string;
  clientName: string | null;
  cameraName: string | null;
}

export interface IncidentPage {
  items: IncidentItem[];
  total: number;
  page: number;
  limit: number;
  /** Nombre d'incidents par catégorie sur la période. */
  counts: Record<IncidentCategory, number>;
}

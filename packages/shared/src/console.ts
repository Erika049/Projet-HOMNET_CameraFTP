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
}

export const settingUpdateSchema = z.object({
  value: z.unknown(),
});
export type SettingUpdateInput = z.infer<typeof settingUpdateSchema>;

// --- Abonnements client (ABO-02, §13.2-13.3) -------------------------------------

export const SUBSCRIPTION_STATUSES = [
  "ACTIVE",
  "GRACE_PERIOD",
  "EXPIRED",
  "SUSPENDED",
  "TERMINATED",
] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  ACTIVE: "Actif",
  GRACE_PERIOD: "Période de grâce",
  EXPIRED: "Expiré",
  SUSPENDED: "Suspendu",
  TERMINATED: "Résilié",
};

/** Offre souscrite par un client, avec historique des changements (§13.3). */
export interface ClientSubscription {
  id: string;
  status: SubscriptionStatus;
  startsAt: string;
  endsAt: string | null;
  graceEndsAt: string | null;
  terminatedAt: string | null;
  plan: { id: string; code: string; name: string };
  changes: {
    id: string;
    fromPlanName: string | null;
    toPlanName: string;
    effectiveAt: string;
    reason: string | null;
    createdAt: string;
  }[];
}

export const subscriptionAssignSchema = z.object({
  planId: z.string().uuid("Offre invalide."),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).optional(),
});
export type SubscriptionAssignInput = z.input<typeof subscriptionAssignSchema>;

export const subscriptionChangePlanSchema = z.object({
  planId: z.string().uuid("Offre invalide."),
  effectiveAt: z.string().datetime({ offset: true }).optional(),
  reason: z.string().trim().max(500).optional(),
});
export type SubscriptionChangePlanInput = z.input<typeof subscriptionChangePlanSchema>;

export const subscriptionActionSchema = z.object({
  reason: z.string().trim().min(3, "Motif requis.").max(500),
});
export type SubscriptionActionInput = z.input<typeof subscriptionActionSchema>;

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

export const folderPurgeSchema = z.object({
  /** Motif obligatoire quand la conservation n'est pas échue (dérogation tracée). */
  overrideReason: z.string().trim().min(3).max(500).optional(),
});
export type FolderPurgeInput = z.infer<typeof folderPurgeSchema>;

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

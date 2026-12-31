import { z } from "zod";
import type { PortalCameraItem } from "./camera";
import type { DownloadLink, VideoItem, VideoPreview, VideoPreviewQuery } from "./video";

export const PORTAL_IMAGE_MAX_PAGE_SIZE = 96;
export const PORTAL_DOWNLOAD_MAX_IMAGES = 50;
export const PORTAL_DOWNLOAD_MAX_BYTES = 100 * 1024 * 1024;
export const PORTAL_ARCHIVE_MAX_DAYS = 90;
export const PORTAL_RETENTION_STANDARD_DAYS = 7;

export const PORTAL_OFFER_CODES = ["standard", "premium", "entreprise"] as const;
export type PortalOfferCode = (typeof PORTAL_OFFER_CODES)[number];

export const PORTAL_OFFER_STATUSES = [
  "active",
  "grace",
  "expired",
  "suspended",
  "cancelled",
] as const;
export type PortalOfferStatus = (typeof PORTAL_OFFER_STATUSES)[number];

export const EXPORT_REQUEST_STATUSES = [
  "pending_validation",
  "preparing",
  "ready",
  "rejected",
  "expired",
  "failed",
] as const;
export type ExportRequestStatus = (typeof EXPORT_REQUEST_STATUSES)[number];

export const EVIDENCE_PROTECTION_STATUSES = [
  "pending_validation",
  "active",
  "renewal_pending",
  "rejected",
  "expired",
  "ended",
] as const;
export type EvidenceProtectionStatus = (typeof EVIDENCE_PROTECTION_STATUSES)[number];

export const portalOfferCodeSchema = z.enum(PORTAL_OFFER_CODES);
export const exportRequestStatusSchema = z.enum(EXPORT_REQUEST_STATUSES);
export const evidenceProtectionStatusSchema = z.enum(EVIDENCE_PROTECTION_STATUSES);

export type PortalProfile = {
  id: string;
  displayName: string;
  clientName: string;
  initials: string;
  accountType: string;
  /** Coordonnées du support HOMNET (paramètres plateforme), null si non renseignées. */
  support: PortalSupportContact;
};

export type PortalSupportContact = {
  email: string | null;
  phone: string | null;
};

export type PortalOffer = {
  code: string;
  name: string;
  status: PortalOfferStatus;
  startedAt: string;
  renewalAt: string;
  maxCameras: number | null;
  maxFrequencySeconds: number;
  maxResolution: string;
  retentionStandardDays: number;
  retentionExtraDays: number;
  storageLabel: string;
  supportLabel: string;
  maxVideos: number | null;
  concurrentGenerations: number | null;
  /**
   * Période maximale d'une vidéo (h) : limite de l'offre, plafonnée à 24 h car le formulaire
   * porte sur une date et une plage horaire (cahier des charges §9.2, §9.9).
   */
  maxVideoPeriodHours: number;
  /** Demandes d'export autorisées par mois calendaire ; null = illimité (ABO-03). */
  maxExportsPerMonth: number | null;
  /** Demandes d'export du mois en cours (refusées et échouées non comptées). */
  exportsThisMonth: number;
};

export type PortalSummary = {
  camerasTotal: number;
  camerasActive: number;
  camerasOffline: number;
  camerasPending: number;
  imagesToday: number;
  imagesYesterday: number;
  storageUsedBytes: number;
  videosTotal: number;
  videosInProgress: number;
  /** Demandes d'export et de Protection des preuves en attente ou en cours de traitement. */
  requestsInProgress: number;
};

export type PortalImage = {
  id: string;
  cameraId: string;
  cameraName: string;
  capturedAt: string;
  receivedAt: string;
  format: string;
  width: number;
  height: number;
  sizeBytes: number;
  availableUntil: string;
};

export type PortalImageQuery = {
  cameraId?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
  order: "asc" | "desc";
};

export type PortalImagePage = {
  items: PortalImage[];
  total: number;
  page: number;
  pageSize: number;
  latestCapturedAt: string | null;
  earliestCapturedAt: string | null;
  /** Jours (AAAA-MM-JJ) de la période masqués ou archivés par HOMNET : indisponibles (CON-02). */
  unavailableDays: string[];
};

export type PortalExportRequest = {
  id: string;
  reference: string | null;
  cameraId: string | null;
  cameraName: string;
  from: string;
  to: string;
  reason: string;
  status: ExportRequestStatus;
  requestedAt: string;
  archiveSizeBytes: number | null;
  downloadUrl: string | null;
};

export type PortalEvidenceProtection = {
  id: string;
  reference: string | null;
  cameraId: string;
  cameraName: string;
  from: string;
  to: string;
  reason: string;
  status: EvidenceProtectionStatus;
  requestedAt: string;
  activeUntil: string | null;
  renewable: boolean;
  renewalRequested: boolean;
  /** Validée sans paiement reçu : protection provisoire (PC-8). */
  paymentPending: boolean;
};

export type PortalArchiveRequestInput = {
  cameraId: string;
  from: string;
  to: string;
  reason: string;
};

export type PortalVideoRequest = VideoItem;

export type PortalImageDownloadInput = {
  imageIds: string[];
};

export type PortalVideoPreviewQuery = VideoPreviewQuery;
export type PortalVideoPreview = VideoPreview;
export type PortalDownloadLink = DownloadLink;

const periodShape = {
  cameraId: z.uuid(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  reason: z
    .string()
    .trim()
    .min(5, "Le motif doit contenir au moins 5 caractères.")
    .max(500, "Le motif ne peut pas dépasser 500 caractères."),
};

function validatePeriod(value: { from: string; to: string }, context: z.RefinementCtx): void {
  const from = Date.parse(value.from);
  const to = Date.parse(value.to);

  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    context.addIssue({
      code: "custom",
      path: ["from"],
      message: "La période est invalide.",
    });
    return;
  }

  if (to <= from) {
    context.addIssue({
      code: "custom",
      path: ["to"],
      message: "La date de fin doit être postérieure à la date de début.",
    });
    return;
  }

  if (to - from > PORTAL_ARCHIVE_MAX_DAYS * 86_400_000) {
    context.addIssue({
      code: "custom",
      path: ["from"],
      message: `La période ne peut pas dépasser ${PORTAL_ARCHIVE_MAX_DAYS} jours.`,
    });
  }
}

export const portalImageQuerySchema = z
  .object({
    cameraId: z.uuid().optional(),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(PORTAL_IMAGE_MAX_PAGE_SIZE).default(24),
    order: z.enum(["asc", "desc"]).default("desc"),
  })
  .superRefine((value, context) => {
    if (!value.from || !value.to) return;
    const from = Date.parse(value.from);
    const to = Date.parse(value.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      context.addIssue({
        code: "custom",
        path: ["from"],
        message: "La période est invalide.",
      });
      return;
    }
    if (to <= from) {
      context.addIssue({
        code: "custom",
        path: ["to"],
        message: "La date de fin doit être postérieure à la date de début.",
      });
    }
  });

export const portalImageDownloadSchema = z.object({
  imageIds: z
    .array(z.string().regex(/^\d+$/, "Identifiant d'image invalide."))
    .min(1, "Sélectionnez au moins une image.")
    .max(
      PORTAL_DOWNLOAD_MAX_IMAGES,
      `Vous pouvez télécharger au maximum ${PORTAL_DOWNLOAD_MAX_IMAGES} images à la fois.`,
    ),
});

export const portalArchiveRequestSchema = z.object(periodShape).superRefine(validatePeriod);

export const portalExportRequestSchema = portalArchiveRequestSchema;
export const portalEvidenceProtectionRequestSchema = portalArchiveRequestSchema;

export type PortalArchiveRequest = z.infer<typeof portalArchiveRequestSchema>;
export type PortalExportRequestInput = z.infer<typeof portalExportRequestSchema>;
export type PortalEvidenceProtectionRequestInput = z.infer<
  typeof portalEvidenceProtectionRequestSchema
>;
export type PortalImageQueryInput = z.input<typeof portalImageQuerySchema>;
export type PortalImageQueryOutput = z.output<typeof portalImageQuerySchema>;

export type PortalCamera = PortalCameraItem;

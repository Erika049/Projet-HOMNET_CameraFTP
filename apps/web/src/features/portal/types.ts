export type CameraStatus = "active" | "pending" | "offline" | "suspended" | "unassigned";

export type OfferStatus = "active" | "grace" | "expired" | "suspended" | "cancelled";

export interface PortalCamera {
  id: string;
  name: string;
  location: string;
  status: CameraStatus;
  frequencySeconds: number;
  lastImageAt: string | null;
  hasImages: boolean;
}

export interface ClientProfile {
  id: string;
  displayName: string;
  clientName: string;
  initials: string;
  accountType: string;
}

export interface Offer {
  code: "standard" | "premium" | "entreprise";
  name: string;
  status: OfferStatus;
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
}

export interface ClientSummary {
  camerasTotal: number;
  camerasActive: number;
  camerasOffline: number;
  camerasPending: number;
  imagesToday: number;
  imagesYesterday: number;
  storageUsedBytes: number;
  videosTotal: number;
  videosInProgress: number;
}

export interface PortalImage {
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
}

export interface ImageQuery {
  cameraId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
  order?: "asc" | "desc";
}

export interface ImagePage {
  items: PortalImage[];
  total: number;
  page: number;
  pageSize: number;
  latestCapturedAt: string | null;
  earliestCapturedAt: string | null;
}

export interface DownloadLink {
  url: string;
  fileName: string;
  expiresAt: string;
}

export type VideoCadence = 5 | 10 | 15 | 25;

export type VideoStatus =
  "pending" | "processing" | "completed" | "completed_with_warning" | "failed" | "cancelled";

export interface VideoRequest {
  id: string;
  name: string;
  cameraId: string;
  cameraName: string;
  from: string;
  to: string;
  cadence: VideoCadence;
  status: VideoStatus;
  createdAt: string;
  imageCount: number;
  durationSeconds: number;
  progressPercent: number;
  sizeBytes: number | null;
  videoUrl: string | null;
  warning: string | null;
}

export interface VideoMissingRange {
  from: string;
  to: string;
}

export interface VideoPreviewQuery {
  cameraId: string;
  from: string;
  to: string;
  cadence: VideoCadence;
}

export interface VideoPreview {
  imageCount: number;
  estimatedDurationSeconds: number;
  missingRanges: VideoMissingRange[];
  existingVideo: VideoRequest | null;
}

export interface CreateVideoInput {
  cameraId: string;
  name: string;
  from: string;
  to: string;
  cadence: VideoCadence;
  regenerate?: boolean;
}

export type ExportStatus = "pending_validation" | "preparing" | "ready" | "rejected";

export type EvidenceProtectionStatus =
  "pending_validation" | "active" | "renewal_pending" | "expired" | "ended";

export interface ExportRequest {
  id: string;
  reference: string | null;
  cameraId: string;
  cameraName: string;
  from: string;
  to: string;
  reason: string;
  status: ExportStatus;
  requestedAt: string;
  archiveSizeBytes: number | null;
  downloadUrl: string | null;
}

export interface EvidenceProtection {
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
}

export interface CreateExportInput {
  cameraId: string;
  from: string;
  to: string;
  reason: string;
}

export interface CreateEvidenceProtectionInput {
  cameraId: string;
  from: string;
  to: string;
  reason: string;
}

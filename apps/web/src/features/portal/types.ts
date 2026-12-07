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

import type { VideoCadence } from "@camera-ftp/shared";

export type { VideoCadence };

export type {
  DownloadLink,
  EvidenceProtectionStatus,
  ExportRequestStatus as ExportStatus,
  PortalCameraItem as PortalCamera,
  PortalCameraStatus as CameraStatus,
  PortalEvidenceProtection as EvidenceProtection,
  PortalExportRequest as ExportRequest,
  PortalImage,
  PortalImagePage as ImagePage,
  PortalImageQueryInput as ImageQuery,
  PortalOffer as Offer,
  PortalOfferStatus as OfferStatus,
  PortalProfile as ClientProfile,
  PortalSummary as ClientSummary,
  PortalArchiveRequestInput as CreateEvidenceProtectionInput,
  PortalArchiveRequestInput as CreateExportInput,
  VideoItem as VideoRequest,
  VideoMissingRange,
  VideoPreview,
  VideoPreviewItem,
  VideoStatus,
} from "@camera-ftp/shared";

export interface VideoPreviewQuery {
  cameraId: string;
  from: string;
  to: string;
  cadence: VideoCadence;
}

export interface CreateVideoInput {
  cameraId: string;
  name: string;
  from: string;
  to: string;
  cadence: VideoCadence;
  regenerate?: boolean;
}

import { Injectable } from "@nestjs/common";
import {
  effectiveVideoPeriodHours,
  formatStorageSize,
  PORTAL_RETENTION_STANDARD_DAYS,
  type EvidenceProtectionStatus,
  type ExportRequestStatus,
  type PortalEvidenceProtection,
  type PortalExportRequest,
  type PortalImage,
  type PortalImagePage,
  type PortalOffer,
  type PortalOfferStatus,
  type PortalProfile,
  type PortalSummary,
} from "@camera-ftp/shared";
import type { EvidenceStatus, ExportStatus, SubscriptionStatus } from "@prisma/client";
import type {
  PortalExportRecord,
  PortalImagePageRecord,
  PortalImageRecord,
  PortalProfileRecord,
  PortalProtectionRecord,
  PortalSubscriptionRecord,
  PortalSummaryRecord,
} from "./portal.repository";

@Injectable()
export class PortalPresenter {
  presentProfile(record: PortalProfileRecord): Omit<PortalProfile, "support"> {
    return {
      id: record.id,
      displayName: record.fullName,
      clientName: record.client?.name ?? "Client",
      initials: initials(record.fullName),
      accountType: record.client ? `Client ${record.client.code}` : "Client",
    };
  }

  presentOffer(record: PortalSubscriptionRecord, exportsThisMonth: number): PortalOffer {
    const plan = record.plan;
    const totalRetentionDays = Math.max(0, plan.retentionDays + plan.extendedRetentionDays);
    const standardDays = Math.min(PORTAL_RETENTION_STANDARD_DAYS, totalRetentionDays);
    const renewalAt = record.endsAt ?? addYear(record.startsAt);

    return {
      code: normalizeOfferCode(plan.code),
      name: plan.name,
      status: offerStatus(record.status),
      startedAt: record.startsAt.toISOString(),
      renewalAt: renewalAt.toISOString(),
      maxCameras: plan.maxCameras,
      maxFrequencySeconds: plan.minCaptureIntervalSec,
      maxResolution: formatResolution(plan.maxImageWidth, plan.maxImageHeight),
      retentionStandardDays: standardDays,
      retentionExtraDays: Math.max(0, totalRetentionDays - standardDays),
      storageLabel: formatStorage(plan.storageQuotaBytes),
      supportLabel: formatSupport(plan.supportChannels),
      maxVideos: plan.maxStoredVideos,
      concurrentGenerations: plan.maxConcurrentVideoJobs,
      maxVideoPeriodHours: effectiveVideoPeriodHours(plan.maxVideoPeriodHours),
      maxExportsPerMonth: plan.maxExportsPerMonth,
      exportsThisMonth,
    };
  }

  presentSummary(record: PortalSummaryRecord): PortalSummary {
    return {
      camerasTotal: record.cameras.total,
      camerasActive: record.cameras.active,
      camerasOffline: record.cameras.offline,
      camerasPending: record.cameras.pending,
      imagesToday: record.imagesToday,
      imagesYesterday: record.imagesYesterday,
      storageUsedBytes: record.storageUsedBytes,
      videosTotal: record.videosTotal,
      videosInProgress: record.videosInProgress,
      requestsInProgress: record.requestsInProgress,
    };
  }

  availableUntil(image: PortalImageRecord, retentionDays: number): Date {
    return new Date(image.receivedAt.getTime() + retentionDays * 86_400_000);
  }

  presentImage(image: PortalImageRecord, retentionDays: number): PortalImage {
    return {
      id: image.id.toString(),
      cameraId: image.cameraId,
      cameraName: image.camera.name,
      capturedAt: capturedAt(image).toISOString(),
      receivedAt: image.receivedAt.toISOString(),
      format: image.format,
      width: image.width,
      height: image.height,
      sizeBytes: image.sizeBytes,
      availableUntil: this.availableUntil(image, retentionDays).toISOString(),
    };
  }

  presentImagePage(
    record: PortalImagePageRecord,
    retentionDays: number,
    page: number,
    pageSize: number,
    unavailableDays: string[],
  ): PortalImagePage {
    return {
      items: record.items.map((item) => this.presentImage(item, retentionDays)),
      total: record.total,
      page,
      pageSize,
      latestCapturedAt: record.latestCapturedAt?.toISOString() ?? null,
      earliestCapturedAt: record.earliestCapturedAt?.toISOString() ?? null,
      unavailableDays,
    };
  }

  presentExport(record: PortalExportRecord, downloadUrl: string | null): PortalExportRequest {
    return {
      id: record.id,
      reference: null,
      cameraId: record.cameraId,
      cameraName: record.camera?.name ?? "Toutes les caméras",
      from: record.periodStart.toISOString(),
      to: record.periodEnd.toISOString(),
      reason: record.reason ?? "",
      status: exportStatus(record.status),
      requestedAt: record.createdAt.toISOString(),
      archiveSizeBytes: record.sizeBytes === null ? null : Number(record.sizeBytes),
      downloadUrl,
    };
  }

  presentProtection(record: PortalProtectionRecord): PortalEvidenceProtection {
    return {
      id: record.id,
      reference: null,
      cameraId: record.cameraId,
      cameraName: record.camera.name,
      from: record.periodStart.toISOString(),
      to: record.periodEnd.toISOString(),
      reason: record.reason,
      status: protectionStatus(record.status, record.renewalRequested),
      requestedAt: record.createdAt.toISOString(),
      activeUntil: record.protectedUntil?.toISOString() ?? null,
      renewable: record.status === "ACTIVE" && !record.renewalRequested,
      renewalRequested: record.renewalRequested,
      paymentPending: record.status === "ACTIVE" && !record.isPaid,
    };
  }

  imageFileName(image: PortalImageRecord): string {
    return `image-${slug(image.camera.name)}-${timestamp(capturedAt(image))}.${image.format.toLowerCase()}`;
  }

  archiveFileName(images: PortalImageRecord[]): string {
    const camera = images[0]?.camera.name ?? "camera";
    return `images-${slug(camera)}-${timestamp(new Date())}.zip`;
  }

  exportFileName(record: PortalExportRecord): string {
    return `export-${slug(record.id)}.zip`;
  }
}

function offerStatus(status: SubscriptionStatus): PortalOfferStatus {
  switch (status) {
    case "ACTIVE":
      return "active";
    case "GRACE_PERIOD":
      return "grace";
    case "EXPIRED":
      return "expired";
    case "SUSPENDED":
      return "suspended";
    case "TERMINATED":
      return "cancelled";
  }
}

function exportStatus(status: ExportStatus): ExportRequestStatus {
  switch (status) {
    case "REQUESTED":
      return "pending_validation";
    case "APPROVED":
    case "PROCESSING":
      return "preparing";
    case "READY":
      return "ready";
    case "REJECTED":
      return "rejected";
    case "EXPIRED":
      return "expired";
    case "FAILED":
      return "failed";
  }
}

function protectionStatus(
  status: EvidenceStatus,
  renewalRequested: boolean,
): EvidenceProtectionStatus {
  switch (status) {
    case "REQUESTED":
      return "pending_validation";
    case "ACTIVE":
      return renewalRequested ? "renewal_pending" : "active";
    case "REJECTED":
      return "rejected";
    case "EXPIRED":
      return "expired";
    case "LIFTED":
      return "ended";
  }
}

function normalizeOfferCode(code: string): string {
  const normalized = code.trim().toLowerCase();
  return normalized === "enterprise" ? "entreprise" : normalized;
}

function formatResolution(width: number | null, height: number | null): string {
  if (width === null && height === null) return "Non limitée";
  return `${width ?? "—"} × ${height ?? "—"}`;
}

function formatStorage(bytes: bigint | null): string {
  return bytes === null ? "Illimité" : formatStorageSize(Number(bytes));
}

function formatSupport(channels: string[]): string {
  if (channels.length === 0) return "Support HOMNET";
  const labels = channels.map((channel) => {
    switch (channel.toUpperCase()) {
      case "EMAIL":
        return "E-mail";
      case "PHONE":
        return "téléphone";
      case "WHATSAPP":
        return "WhatsApp";
      case "SMS":
        return "SMS";
      default:
        return channel;
    }
  });
  if (labels.length === 1) return `Support ${labels[0]}`;
  return `Support ${labels.slice(0, -1).join(", ")} et ${labels.at(-1)}`;
}

function capturedAt(image: PortalImageRecord): Date {
  return image.capturedAt ?? image.receivedAt;
}

function initials(displayName: string): string {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  const value = words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
  return value || "CL";
}

function addYear(value: Date): Date {
  const result = new Date(value);
  result.setUTCFullYear(result.getUTCFullYear() + 1);
  return result;
}

function slug(value: string): string {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "camera"
  );
}

function timestamp(value: Date): string {
  const year = value.getUTCFullYear();
  const month = `${value.getUTCMonth() + 1}`.padStart(2, "0");
  const day = `${value.getUTCDate()}`.padStart(2, "0");
  const hours = `${value.getUTCHours()}`.padStart(2, "0");
  const minutes = `${value.getUTCMinutes()}`.padStart(2, "0");
  const seconds = `${value.getUTCSeconds()}`.padStart(2, "0");
  return `${year}${month}${day}-${hours}${minutes}${seconds}`;
}

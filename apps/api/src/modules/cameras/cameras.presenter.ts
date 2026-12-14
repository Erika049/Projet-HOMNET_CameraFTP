import { Injectable } from "@nestjs/common";
import type {
  CameraItem,
  CameraStatus,
  PortalCameraItem,
  PortalCameraStatus,
} from "@camera-ftp/shared";
import type { CameraRecord, PortalCameraRecord } from "./cameras.types";

@Injectable()
export class CamerasPresenter {
  present(record: CameraRecord): CameraItem {
    return {
      id: record.id,
      clientId: record.clientId,
      clientName: record.client.companyName,
      name: record.name,
      serialNumber: record.serialNumber,
      manufacturer: record.manufacturer,
      model: record.model,
      location: record.location,
      resolution: record.resolution,
      transferProtocol: record.transferProtocol,
      status: record.status,
      captureIntervalSeconds: record.captureIntervalSeconds,
      lastReceivedAt: record.lastReceivedAt?.toISOString() ?? null,
      imagesCount: record._count.images,
      transferAccount: record.transferAccount
        ? {
            username: record.transferAccount.username,
            homeDir: record.transferAccount.homeDir,
            status: record.transferAccount.status,
            lastPasswordResetAt: record.transferAccount.lastPasswordResetAt?.toISOString() ?? null,
            createdAt: record.transferAccount.createdAt.toISOString(),
            updatedAt: record.transferAccount.updatedAt.toISOString(),
          }
        : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  presentPortal(record: PortalCameraRecord): PortalCameraItem {
    return {
      id: record.id,
      name: record.name,
      location: record.location ?? "",
      status: portalStatus(record.status),
      frequencySeconds: record.captureIntervalSeconds,
      lastImageAt: record.lastReceivedAt?.toISOString() ?? null,
      hasImages: record._count.images > 0,
    };
  }
}

function portalStatus(status: CameraStatus): PortalCameraStatus {
  switch (status) {
    case "active":
      return "active";
    case "en_attente":
      return "pending";
    case "hors_ligne":
      return "offline";
    case "desactivee":
      return "suspended";
  }
}

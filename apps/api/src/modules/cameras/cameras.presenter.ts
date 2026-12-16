import { Injectable } from "@nestjs/common";
import type {
  CameraItem,
  CameraOwnershipTransferItem,
  CameraStatus,
  PortalFormerCameraItem,
  PortalCameraItem,
  PortalCameraStatus,
} from "@camera-ftp/shared";
import type {
  CameraRecord,
  FormerCameraRecord,
  OwnershipTransferRecord,
  PortalCameraRecord,
} from "./cameras.types";

@Injectable()
export class CamerasPresenter {
  present(record: CameraRecord): CameraItem {
    return {
      id: record.id,
      clientId: record.clientId,
      clientName: record.client?.name ?? null,
      name: record.name,
      serialNumber: record.serialNumber,
      manufacturer: record.manufacturer,
      model: record.model,
      location: record.location,
      resolutionWidth: record.resolutionWidth,
      resolutionHeight: record.resolutionHeight,
      transferProtocol: record.protocol,
      status: record.status,
      captureIntervalSeconds: record.captureIntervalSeconds,
      lastReceivedAt: record.lastImageAt?.toISOString() ?? null,
      imagesCount: record._count.images,
      transferAccount: record.transferAccount
        ? {
            username: record.transferAccount.username,
            homeDir: record.transferAccount.homeDir,
            status: record.transferAccount.status,
            passwordSetAt: record.transferAccount.passwordSetAt.toISOString(),
            lastLoginAt: record.transferAccount.lastLoginAt?.toISOString() ?? null,
            createdAt: record.transferAccount.createdAt.toISOString(),
            updatedAt: record.transferAccount.updatedAt.toISOString(),
          }
        : null,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }

  presentTransfer(record: OwnershipTransferRecord): CameraOwnershipTransferItem {
    return {
      id: record.id,
      fromClientId: record.fromClientId,
      fromClientName: record.fromClient?.name ?? null,
      toClientId: record.toClientId,
      toClientName: record.toClient.name,
      performedByName: record.performedBy.fullName,
      transferredAt: record.transferredAt.toISOString(),
      oldImagesDeleteAt: record.oldImagesDeleteAt.toISOString(),
      note: record.note,
    };
  }

  presentFormer(record: FormerCameraRecord): PortalFormerCameraItem {
    return {
      id: record.cameraId,
      name: record.name,
      transferredAt: record.transferredAt.toISOString(),
      imagesAvailableUntil: record.oldImagesDeleteAt.toISOString(),
    };
  }

  presentPortal(record: PortalCameraRecord): PortalCameraItem {
    return {
      id: record.id,
      name: record.name,
      location: record.location ?? "",
      status: portalStatus(record.status),
      frequencySeconds: record.captureIntervalSeconds,
      lastImageAt: record.lastImageAt?.toISOString() ?? null,
      hasImages: record._count.images > 0,
    };
  }
}

function portalStatus(status: CameraStatus): PortalCameraStatus {
  switch (status) {
    case "ACTIVE":
      return "active";
    case "PENDING":
      return "pending";
    case "OFFLINE":
      return "offline";
    case "SUSPENDED":
    case "DETACHED":
      return "suspended";
  }
}

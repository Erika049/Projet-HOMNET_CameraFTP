import type { CameraSortField, SortState } from "@camera-ftp/shared";
import type {
  CameraStatus,
  ClientStatus,
  Manufacturer,
  Prisma,
  TransferAccountStatus,
  TransferProtocol,
} from "@prisma/client";

export const cameraListInclude = {
  client: { select: { id: true, name: true, status: true } },
  transferAccount: {
    select: {
      username: true,
      homeDir: true,
      status: true,
      passwordSetAt: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
    },
  },
  _count: { select: { images: true } },
} satisfies Prisma.CameraInclude;

export type CameraRecord = Prisma.CameraGetPayload<{ include: typeof cameraListInclude }>;

export const portalCameraSelect = {
  id: true,
  name: true,
  location: true,
  status: true,
  captureIntervalSeconds: true,
  lastImageAt: true,
  _count: { select: { images: true } },
} satisfies Prisma.CameraSelect;

export type PortalCameraRecord = Prisma.CameraGetPayload<{ select: typeof portalCameraSelect }>;

export type CameraListInput = {
  page: number;
  pageSize: number;
  search?: string;
  status?: CameraStatus;
  clientId?: string;
  sort?: SortState<CameraSortField>;
};

export type CameraClientRecord = {
  id: string;
  name: string;
  status: ClientStatus;
};

export type CreateTransferAccountRecord = {
  username: string;
  homeDir: string;
  status: TransferAccountStatus;
};

export type CreateCameraRecord = {
  clientId: string;
  name: string;
  serialNumber: string;
  manufacturer: Manufacturer;
  model: string | null;
  location: string;
  resolutionWidth: number;
  resolutionHeight: number;
  protocol: TransferProtocol;
  captureIntervalSeconds: number;
};

export type UpdateCameraRecord = {
  name?: string;
  manufacturer?: Manufacturer;
  model?: string | null;
  location?: string;
  resolutionWidth?: number;
  resolutionHeight?: number;
  protocol?: TransferProtocol;
  captureIntervalSeconds?: number;
};

export const ownershipTransferInclude = {
  fromClient: { select: { name: true } },
  toClient: { select: { name: true } },
  performedBy: { select: { fullName: true } },
} satisfies Prisma.CameraOwnershipTransferInclude;

export type OwnershipTransferRecord = Prisma.CameraOwnershipTransferGetPayload<{
  include: typeof ownershipTransferInclude;
}>;

export type OwnershipTransferInput = {
  cameraId: string;
  transferredAt: Date;
  fromClientId: string | null;
  toClientId: string;
  performedById: string;
  note: string | null;
  previousStatus: CameraStatus;
  status: CameraStatus;
  transferStatus: TransferAccountStatus | undefined;
  oldImagesDeleteAt: Date;
};

export type FormerCameraRecord = {
  cameraId: string;
  name: string;
  transferredAt: Date;
  oldImagesDeleteAt: Date;
};

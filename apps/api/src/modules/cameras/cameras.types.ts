import type {
  CameraProtocol,
  CameraStatus,
  CameraTransferAccountStatus,
  ClientStatus,
  Prisma,
} from "@prisma/client";

export const cameraListInclude = {
  client: { select: { id: true, companyName: true, status: true } },
  transferAccount: {
    select: {
      username: true,
      homeDir: true,
      status: true,
      lastPasswordResetAt: true,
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
  lastReceivedAt: true,
  _count: { select: { images: true } },
} satisfies Prisma.CameraSelect;

export type PortalCameraRecord = Prisma.CameraGetPayload<{ select: typeof portalCameraSelect }>;

export type CameraListInput = {
  page: number;
  pageSize: number;
  search?: string;
  status?: CameraStatus;
  clientId?: string;
};

export type CameraClientRecord = {
  id: string;
  companyName: string;
  status: ClientStatus;
};

export type CreateTransferAccountRecord = {
  username: string;
  homeDir: string;
  status: CameraTransferAccountStatus;
};

export type CreateCameraRecord = {
  clientId: string;
  name: string;
  serialNumber: string;
  manufacturer: string;
  model: string | null;
  location: string;
  resolution: string;
  transferProtocol: CameraProtocol;
  captureIntervalSeconds: number;
};

export type UpdateCameraRecord = {
  name?: string;
  manufacturer?: string;
  model?: string | null;
  location?: string;
  resolution?: string;
  transferProtocol?: CameraProtocol;
  captureIntervalSeconds?: number;
};

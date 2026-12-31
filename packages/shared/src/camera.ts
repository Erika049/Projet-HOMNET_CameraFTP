import { z } from "zod";
import { sortSchema } from "./sorting";

export const CAMERA_STATUSES = ["PENDING", "ACTIVE", "OFFLINE", "SUSPENDED", "DETACHED"] as const;
export type CameraStatus = (typeof CAMERA_STATUSES)[number];

export const CAMERA_PROTOCOLS = ["FTP", "FTPS", "SFTP"] as const;
export type CameraProtocol = (typeof CAMERA_PROTOCOLS)[number];

export const CAMERA_TRANSFER_ACCOUNT_STATUSES = ["ACTIVE", "BLOCKED"] as const;
export type CameraTransferAccountStatus = (typeof CAMERA_TRANSFER_ACCOUNT_STATUSES)[number];

export const CAMERA_MANAGED_STATUSES = ["ACTIVE", "OFFLINE", "SUSPENDED"] as const;
export type CameraManagedStatus = (typeof CAMERA_MANAGED_STATUSES)[number];

export const CAMERA_MANUFACTURERS = ["HIKVISION", "DAHUA", "UNIVIEW", "OTHER"] as const;
export type CameraManufacturer = (typeof CAMERA_MANUFACTURERS)[number];
export const PORTAL_CAMERA_STATUSES = ["active", "pending", "offline", "suspended"] as const;
export type PortalCameraStatus = (typeof PORTAL_CAMERA_STATUSES)[number];

export const cameraStatusSchema = z.enum(CAMERA_STATUSES);
export const cameraProtocolSchema = z.enum(CAMERA_PROTOCOLS);
export const cameraManufacturerSchema = z.enum(CAMERA_MANUFACTURERS);
const resolutionSideSchema = z.number().int().min(1).max(10_000);
export const cameraStatusUpdateSchema = z.object({
  status: z.enum(CAMERA_MANAGED_STATUSES),
});

export const createCameraSchema = z.object({
  clientId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  serialNumber: z.string().trim().min(1).max(80),
  manufacturer: cameraManufacturerSchema,
  model: z.string().trim().max(80).nullable().optional(),
  location: z.string().trim().min(1).max(160),
  resolutionWidth: resolutionSideSchema,
  resolutionHeight: resolutionSideSchema,
  transferProtocol: cameraProtocolSchema.optional(),
  captureIntervalSeconds: z.number().int().min(1).max(3600).optional(),
});

export const updateCameraSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  manufacturer: cameraManufacturerSchema.optional(),
  model: z.string().trim().max(80).nullable().optional(),
  location: z.string().trim().min(1).max(160).optional(),
  resolutionWidth: resolutionSideSchema.optional(),
  resolutionHeight: resolutionSideSchema.optional(),
  transferProtocol: cameraProtocolSchema.optional(),
  captureIntervalSeconds: z.number().int().min(1).max(3600).optional(),
});

export type CreateCameraInput = z.infer<typeof createCameraSchema>;
export type UpdateCameraInput = z.infer<typeof updateCameraSchema>;
export type CameraStatusUpdateInput = z.infer<typeof cameraStatusUpdateSchema>;

export type CameraTransferAccountSummary = {
  username: string;
  homeDir: string;
  status: CameraTransferAccountStatus;
  /** Date à laquelle le mot de passe actuel a été défini (création ou réinitialisation). */
  passwordSetAt: string;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CameraTransferCredentials = {
  username: string;
  password: string;
  homeDir: string;
};

export type CameraItem = {
  id: string;
  /** Vide si la caméra est désassociée de tout client (statut DETACHED). */
  clientId: string | null;
  clientName: string | null;
  name: string;
  serialNumber: string;
  manufacturer: CameraManufacturer;
  model: string | null;
  location: string | null;
  resolutionWidth: number | null;
  resolutionHeight: number | null;
  transferProtocol: CameraProtocol;
  status: CameraStatus;
  captureIntervalSeconds: number;
  lastReceivedAt: string | null;
  imagesCount: number;
  transferAccount: CameraTransferAccountSummary | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateCameraResult = {
  camera: CameraItem;
  transferAccount: CameraTransferCredentials;
};

export type CameraListPage = {
  items: CameraItem[];
  total: number;
  page: number;
  pageSize: number;
};

export type PortalCameraItem = {
  id: string;
  name: string;
  location: string;
  status: PortalCameraStatus;
  frequencySeconds: number;
  lastImageAt: string | null;
  hasImages: boolean;
};

// --- Transfert de propriété (CAM-07, cahier des charges §6.4, décision PC-9) -------

/** Les anciennes images restent à l'ancien propriétaire, puis sont supprimées (PC-9). */
export const OWNERSHIP_TRANSFER_OLD_IMAGES_DAYS = 30;

export const cameraOwnershipTransferSchema = z.object({
  toClientId: z.uuid("Choisissez le nouveau client."),
  note: z.string().trim().max(500, "500 caractères au maximum.").optional(),
  /** Confirmation explicite de l'opération (§6.4 : opération dédiée et confirmée). */
  confirm: z.literal(true, "Confirmez le transfert."),
});
export type CameraOwnershipTransferInput = z.infer<typeof cameraOwnershipTransferSchema>;

export type CameraOwnershipTransferItem = {
  id: string;
  fromClientId: string | null;
  fromClientName: string | null;
  toClientId: string;
  toClientName: string;
  performedByName: string;
  transferredAt: string;
  /** Suppression des images de l'ancien propriétaire (transfert + 30 jours). */
  oldImagesDeleteAt: string;
  note: string | null;
};

export type CameraOwnershipTransferResult = {
  camera: CameraItem;
  transfer: CameraOwnershipTransferItem;
  /** Nouveau mot de passe de transfert, affiché une seule fois ; null sans compte de transfert. */
  transferAccount: CameraTransferCredentials | null;
};

/** Caméra transférée à un autre client : ses anciennes images restent visibles jusqu'à J+30. */
export type PortalFormerCameraItem = {
  id: string;
  name: string;
  transferredAt: string;
  imagesAvailableUntil: string;
};

// --- Tri de la liste des caméras de la console (PH-14) ----------------------------------

export const CAMERA_SORT_FIELDS = [
  "name",
  "client",
  "model",
  "captureInterval",
  "lastImageAt",
  "status",
  "protocol",
  "createdAt",
] as const;
export type CameraSortField = (typeof CAMERA_SORT_FIELDS)[number];
export const cameraSortSchema = sortSchema(CAMERA_SORT_FIELDS, {
  sort: "createdAt",
  order: "desc",
});

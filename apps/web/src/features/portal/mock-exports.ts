import { ApiError } from "../../lib/api-client";
import { mockCameras } from "./mock-data";
import type {
  CreateEvidenceProtectionInput,
  CreateExportInput,
  EvidenceProtection,
  ExportRequest,
} from "./types";

const DAY_MS = 86_400_000;
const ARCHIVE_DAYS = 90;
const BASSA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e03";
const GRUE_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";

function cameraName(cameraId: string): string {
  return mockCameras.find((camera) => camera.id === cameraId)?.name ?? "Caméra inconnue";
}

function dayAt(daysAgo: number, hours: number, minutes = 0): Date {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function period(from: Date, to: Date) {
  return { from: from.toISOString(), to: to.toISOString() };
}

const bassaPeriod = period(dayAt(17, 0), dayAt(16, 23, 59));
const gruePeriod = period(dayAt(36, 0), dayAt(30, 23, 59));

export const mockExports: ExportRequest[] = [
  {
    id: "export-001",
    reference: null,
    cameraId: BASSA_ID,
    cameraName: cameraName(BASSA_ID),
    ...bassaPeriod,
    reason: "Litige livraison",
    status: "pending_validation",
    requestedAt: dayAt(2, 10).toISOString(),
    archiveSizeBytes: null,
    downloadUrl: null,
  },
  {
    id: "export-002",
    reference: "EXP-2026-092",
    cameraId: GRUE_ID,
    cameraName: cameraName(GRUE_ID),
    ...gruePeriod,
    reason: "Dossier assurance",
    status: "ready",
    requestedAt: dayAt(5, 14).toISOString(),
    archiveSizeBytes: 3.2 * 1024 ** 3,
    downloadUrl: null,
  },
];

export const mockProtections: EvidenceProtection[] = [
  {
    id: "protection-001",
    reference: "PV-2026-118",
    cameraId: BASSA_ID,
    cameraName: cameraName(BASSA_ID),
    ...bassaPeriod,
    reason: "Procédure contentieuse",
    status: "active",
    requestedAt: dayAt(16, 9).toISOString(),
    activeUntil: addDays(new Date(), 75).toISOString(),
    renewable: true,
    renewalRequested: false,
    paymentPending: false,
  },
];

function validateArchivePeriod(from: Date, to: Date): void {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new ApiError(422, "INVALID_PERIOD", "Sélectionnez une période valide.");
  }
  if (to.getTime() <= from.getTime()) {
    throw new ApiError(
      422,
      "INVALID_PERIOD",
      "La date de fin doit être postérieure à la date de début.",
    );
  }

  const now = new Date();
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);
  if (to.getTime() > todayEnd.getTime()) {
    throw new ApiError(422, "PERIOD_IN_FUTURE", "La période ne peut pas être dans le futur.");
  }

  const archiveStart = new Date(Date.now() - ARCHIVE_DAYS * DAY_MS);
  archiveStart.setHours(0, 0, 0, 0);
  if (from.getTime() < archiveStart.getTime()) {
    throw new ApiError(
      422,
      "PERIOD_UNAVAILABLE",
      "La période demandée dépasse la fenêtre d'archivage de 90 jours.",
    );
  }
}

function validateReason(reason: string): string {
  const trimmed = reason.trim();
  if (trimmed.length < 5) {
    throw new ApiError(422, "REASON_REQUIRED", "Précisez le motif de votre demande.");
  }
  return trimmed;
}

export function createMockExportRequest(input: CreateExportInput): ExportRequest {
  const camera = mockCameras.find((item) => item.id === input.cameraId);
  if (!camera) {
    throw new ApiError(404, "CAMERA_NOT_FOUND", "Cette caméra est introuvable.");
  }

  const from = new Date(input.from);
  const to = new Date(input.to);
  validateArchivePeriod(from, to);

  const request: ExportRequest = {
    id: `export-${Date.now()}`,
    reference: null,
    cameraId: camera.id,
    cameraName: camera.name,
    from: from.toISOString(),
    to: to.toISOString(),
    reason: validateReason(input.reason),
    status: "pending_validation",
    requestedAt: new Date().toISOString(),
    archiveSizeBytes: null,
    downloadUrl: null,
  };

  mockExports.unshift(request);
  return request;
}

export function createMockEvidenceProtection(
  input: CreateEvidenceProtectionInput,
): EvidenceProtection {
  const camera = mockCameras.find((item) => item.id === input.cameraId);
  if (!camera) {
    throw new ApiError(404, "CAMERA_NOT_FOUND", "Cette caméra est introuvable.");
  }

  const from = new Date(input.from);
  const to = new Date(input.to);
  validateArchivePeriod(from, to);

  const protection: EvidenceProtection = {
    id: `protection-${Date.now()}`,
    reference: null,
    cameraId: camera.id,
    cameraName: camera.name,
    from: from.toISOString(),
    to: to.toISOString(),
    reason: validateReason(input.reason),
    status: "pending_validation",
    requestedAt: new Date().toISOString(),
    activeUntil: null,
    renewable: false,
    renewalRequested: false,
    paymentPending: false,
  };

  mockProtections.unshift(protection);
  return protection;
}

export function renewMockEvidenceProtection(id: string): EvidenceProtection {
  const protection = mockProtections.find((item) => item.id === id);
  if (!protection) {
    throw new ApiError(404, "PROTECTION_NOT_FOUND", "Cette protection est introuvable.");
  }
  if (protection.status !== "active") {
    throw new ApiError(
      409,
      "PROTECTION_NOT_ACTIVE",
      "Seule une protection active peut être renouvelée.",
    );
  }
  if (protection.renewalRequested) {
    throw new ApiError(
      409,
      "RENEWAL_ALREADY_REQUESTED",
      "Un renouvellement est déjà en attente de validation.",
    );
  }

  protection.renewalRequested = true;
  return protection;
}

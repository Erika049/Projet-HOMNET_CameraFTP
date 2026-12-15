import { z } from "zod";
import type { ExportStatus } from "./console";

// --- Exports d'archives côté HOMNET (CON-05, §10.6, PC-9) ----------------------

export const EXPORTS_QUEUE = "exports";
export const EXPORT_JOB_NAME = "prepare";
export const EXPORT_JOB_VERSION = 1;

/** Durée de mise à disposition de l'archive après préparation. */
export const EXPORT_DOWNLOAD_WINDOW_DAYS = 7;

/** Fenêtre d'export après résiliation : client's `exportEndsAt` la porte déjà. */
export const EXPORT_WINDOW_CLOSED = "EXPORT_WINDOW_CLOSED";

/** Fenêtre d'export après expiration d'abonnement : grâce + 90 jours (PC-9). */
export const POST_EXPIRATION_EXPORT_DAYS = 90;

export type ExportJobData = {
  exportRequestId: string;
};

const isoPeriod = {
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
};

function validateExportPeriod(
  value: { from: string; to: string },
  context: z.RefinementCtx,
): void {
  const from = Date.parse(value.from);
  const to = Date.parse(value.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    context.addIssue({
      code: "custom",
      path: ["to"],
      message: "La période demandée est invalide.",
    });
  }
}

/** Export initié par un administrateur HOMNET pour le compte d'un client. */
export const createAdminExportSchema = z
  .object({
    clientId: z.uuid(),
    cameraId: z.uuid().nullable().optional(),
    ...isoPeriod,
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine(validateExportPeriod);

export type CreateAdminExportInput = z.infer<typeof createAdminExportSchema>;

/** Export créé par HOMNET pour le compte d'un client (origine ADMIN). */
export interface AdminExportResult {
  id: string;
  clientId: string;
  cameraId: string | null;
  periodStart: string;
  periodEnd: string;
  reason: string | null;
  status: ExportStatus;
  origin: string;
  createdAt: string;
}

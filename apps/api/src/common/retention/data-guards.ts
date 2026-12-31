import type { EvidenceStatus, ExportStatus } from "@prisma/client";

/**
 * Une protection des preuves demandée ou en vigueur fige sa période : ni suppression ni
 * remplacement de l'original (CON-03, CON-04, CON-07, PC-8).
 */
export const PROTECTING_EVIDENCE: EvidenceStatus[] = ["REQUESTED", "ACTIVE"];

/** Un export non terminé peut encore lire les originaux : on attend sa fin (CON-04). */
export const EXPORT_IN_PROGRESS: ExportStatus[] = ["REQUESTED", "APPROVED", "PROCESSING"];

/** Période couverte par une protection. */
export interface ProtectedPeriod {
  periodStart: Date;
  periodEnd: Date;
}

/**
 * Une image est couverte si sa date de capture (ou à défaut de réception) tombe dans l'une des
 * périodes protégées, bornes incluses.
 */
export function isUnderProtection(
  image: { capturedAt: Date | null; receivedAt: Date },
  periods: readonly ProtectedPeriod[],
): boolean {
  const at = image.capturedAt ?? image.receivedAt;
  return periods.some((p) => at >= p.periodStart && at <= p.periodEnd);
}

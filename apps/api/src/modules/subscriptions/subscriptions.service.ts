import { Injectable } from "@nestjs/common";
import type { PlanSummary, PlanUpdateInput } from "@camera-ftp/shared";
import { notFound } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";

/**
 * Offres commerciales (ABO-*) : lecture pour la console, modification des valeurs
 * paramétrables réservée aux réglages HOMNET (settings.manage). Aucune valeur
 * commerciale n'est codée en dur.
 */
@Injectable()
export class SubscriptionsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listPlans(): Promise<PlanSummary[]> {
    const plans = await this.prisma.plan.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: {
            subscriptions: { where: { status: { in: ["ACTIVE", "GRACE_PERIOD"] } } },
          },
        },
      },
    });
    return plans.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      isActive: p.isActive,
      isCustom: p.isCustom,
      maxCameras: p.maxCameras,
      minCaptureIntervalSec: p.minCaptureIntervalSec,
      maxImageWidth: p.maxImageWidth,
      maxImageHeight: p.maxImageHeight,
      retentionDays: p.retentionDays,
      extendedRetentionDays: p.extendedRetentionDays,
      storageQuotaBytes: p.storageQuotaBytes === null ? null : Number(p.storageQuotaBytes),
      maxConcurrentVideoJobs: p.maxConcurrentVideoJobs,
      maxVideoPeriodHours: p.maxVideoPeriodHours,
      maxStoredVideos: p.maxStoredVideos,
      maxExportsPerMonth: p.maxExportsPerMonth,
      supportChannels: p.supportChannels,
      validityDays: p.validityDays,
      clientCount: p._count.subscriptions,
    }));
  }

  async updatePlan(
    actor: AuthUser,
    planId: string,
    input: PlanUpdateInput,
    meta: RequestMeta,
  ): Promise<PlanSummary> {
    const existing = await this.prisma.plan.findUnique({ where: { id: planId } });
    if (!existing) throw notFound("PLAN_NOT_FOUND", "Offre introuvable.");

    const updated = await this.prisma.plan.update({
      where: { id: planId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.maxCameras !== undefined ? { maxCameras: input.maxCameras } : {}),
        ...(input.minCaptureIntervalSec !== undefined
          ? { minCaptureIntervalSec: input.minCaptureIntervalSec }
          : {}),
        ...(input.maxImageWidth !== undefined ? { maxImageWidth: input.maxImageWidth } : {}),
        ...(input.maxImageHeight !== undefined ? { maxImageHeight: input.maxImageHeight } : {}),
        ...(input.retentionDays !== undefined ? { retentionDays: input.retentionDays } : {}),
        ...(input.extendedRetentionDays !== undefined
          ? { extendedRetentionDays: input.extendedRetentionDays }
          : {}),
        ...(input.storageQuotaBytes !== undefined
          ? { storageQuotaBytes: input.storageQuotaBytes === null ? null : BigInt(input.storageQuotaBytes) }
          : {}),
        ...(input.maxConcurrentVideoJobs !== undefined
          ? { maxConcurrentVideoJobs: input.maxConcurrentVideoJobs }
          : {}),
        ...(input.maxVideoPeriodHours !== undefined
          ? { maxVideoPeriodHours: input.maxVideoPeriodHours }
          : {}),
        ...(input.maxStoredVideos !== undefined ? { maxStoredVideos: input.maxStoredVideos } : {}),
        ...(input.maxExportsPerMonth !== undefined
          ? { maxExportsPerMonth: input.maxExportsPerMonth }
          : {}),
        ...(input.validityDays !== undefined ? { validityDays: input.validityDays } : {}),
      },
    });

    await this.audit.record({
      action: "plan.updated",
      actor: actorOf(actor),
      meta,
      target: { type: "plan", id: planId, label: `${existing.code} · ${existing.name}` },
      metadata: { changed: Object.keys(input) },
    });

    return (await this.listPlans()).find((p) => p.id === planId)!;
  }
}

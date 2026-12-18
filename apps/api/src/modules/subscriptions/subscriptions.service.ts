import { Injectable } from "@nestjs/common";
import type { PlanCreateInput, PlanSummary, PlanUpdateInput } from "@camera-ftp/shared";
import { conflict, notFound } from "../../common/errors";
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
      orderBy: [
        { isCustom: "asc" },
        { maxCameras: { sort: "asc", nulls: "last" } },
        { name: "asc" },
      ],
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

  async createPlan(
    actor: AuthUser,
    input: PlanCreateInput,
    meta: RequestMeta,
  ): Promise<PlanSummary> {
    const code = input.code.toUpperCase();
    const clash = await this.prisma.plan.findUnique({ where: { code } });
    if (clash) throw conflict("PLAN_CODE_CONFLICT", "Ce code d'offre est déjà utilisé.");

    const created = await this.prisma.plan.create({
      data: {
        code,
        name: input.name,
        description: input.description ?? null,
        isCustom: input.isCustom ?? false,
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
        ...(input.storageQuotaBytes !== undefined && input.storageQuotaBytes !== null
          ? { storageQuotaBytes: BigInt(input.storageQuotaBytes) }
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
      action: "plan.created",
      actor: actorOf(actor),
      meta,
      target: { type: "plan", id: created.id, label: `${created.code} · ${created.name}` },
      metadata: { isCustom: created.isCustom },
    });

    return (await this.listPlans()).find((p) => p.id === created.id)!;
  }

  async duplicatePlan(actor: AuthUser, planId: string, meta: RequestMeta): Promise<PlanSummary> {
    const source = await this.prisma.plan.findUnique({ where: { id: planId } });
    if (!source) throw notFound("PLAN_NOT_FOUND", "Offre introuvable.");

    let suffix = 2;
    let code = `${source.code}-COPIE`;
    while (await this.prisma.plan.findUnique({ where: { code } })) {
      code = `${source.code}-COPIE-${suffix}`;
      suffix += 1;
    }

    const { id: _id, createdAt: _c, updatedAt: _u, ...data } = source;
    const created = await this.prisma.plan.create({
      data: {
        ...data,
        code,
        name: `${source.name} (copie)`,
        isActive: false,
        storageQuotaBytes: source.storageQuotaBytes,
      },
    });

    await this.audit.record({
      action: "plan.duplicated",
      actor: actorOf(actor),
      meta,
      target: { type: "plan", id: created.id, label: `${created.code} · ${created.name}` },
      metadata: { sourcePlanId: planId },
    });

    return (await this.listPlans()).find((p) => p.id === created.id)!;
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
          ? {
              storageQuotaBytes:
                input.storageQuotaBytes === null ? null : BigInt(input.storageQuotaBytes),
            }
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

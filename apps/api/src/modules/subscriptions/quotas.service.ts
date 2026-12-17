import { Injectable } from "@nestjs/common";
import type { QuotaExceedance, QuotaMetric, QuotaReport } from "@camera-ftp/shared";
import { PrismaService } from "../../database/prisma.service";

const OPEN_SUBSCRIPTION_STATUSES = ["ACTIVE", "GRACE_PERIOD"] as const;

/**
 * Détection des dépassements de quotas (ABO-03, §13.4) : compare, pour chaque
 * client ayant un abonnement actif ou en grâce, sa consommation réelle aux
 * limites de son offre (caméras, stockage, vidéos, exports mensuels).
 *
 * La détection est en lecture seule : les conséquences (notification, limitation,
 * facturation, suspension) relèvent des conditions commerciales et sont appliquées
 * par les mécanismes dédiés (contrôle à la création de caméra, notifications).
 */
@Injectable()
export class QuotasService {
  constructor(private readonly prisma: PrismaService) {}

  async report(now: Date = new Date()): Promise<QuotaReport> {
    const subscriptions = await this.prisma.subscription.findMany({
      where: { status: { in: [...OPEN_SUBSCRIPTION_STATUSES] } },
      include: {
        plan: true,
        client: { select: { id: true, name: true } },
      },
      orderBy: { startsAt: "desc" },
    });

    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const exceedances: QuotaExceedance[] = [];

    for (const sub of subscriptions) {
      const plan = sub.plan;
      const clientId = sub.clientId;
      const base = { clientId, clientName: sub.client.name, planName: plan.name };

      const checks: { metric: QuotaMetric; used: number; limit: number | null }[] = [];

      if (plan.maxCameras !== null) {
        const cameras = await this.prisma.camera.count({
          where: { clientId, status: { not: "DETACHED" } },
        });
        checks.push({ metric: "CAMERAS", used: cameras, limit: plan.maxCameras });
      }

      if (plan.storageQuotaBytes !== null) {
        const storage = await this.prisma.image.aggregate({
          where: { clientId },
          _sum: { sizeBytes: true },
        });
        checks.push({
          metric: "STORAGE",
          used: Number(storage._sum.sizeBytes ?? 0),
          limit: Number(plan.storageQuotaBytes),
        });
      }

      if (plan.maxStoredVideos !== null) {
        const videos = await this.prisma.timelapseVideo.count({
          where: { clientId, deletedAt: null },
        });
        checks.push({ metric: "VIDEOS", used: videos, limit: plan.maxStoredVideos });
      }

      if (plan.maxExportsPerMonth !== null) {
        const exports = await this.prisma.exportRequest.count({
          where: { clientId, createdAt: { gte: monthStart } },
        });
        checks.push({ metric: "EXPORTS", used: exports, limit: plan.maxExportsPerMonth });
      }

      for (const check of checks) {
        if (check.limit !== null && check.used > check.limit) {
          exceedances.push({ ...base, metric: check.metric, used: check.used, limit: check.limit });
        }
      }
    }

    return {
      checkedAt: now.toISOString(),
      clientsChecked: subscriptions.length,
      exceedances,
    };
  }
}

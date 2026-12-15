import type { QuotaExceedance } from "@camera-ftp/shared";
import type { PrismaService } from "../../database/prisma.service";
import { QuotasService } from "./quotas.service";

const NOW = new Date("2026-12-15T12:00:00Z");

function makePlan(overrides: Record<string, unknown> = {}) {
  return {
    id: "plan-1",
    code: "PREMIUM",
    name: "Premium",
    maxCameras: 10,
    minCaptureIntervalSec: 3,
    maxImageWidth: null,
    maxImageHeight: null,
    retentionDays: 7,
    extendedRetentionDays: 30,
    storageQuotaBytes: 50_000_000_000n,
    maxConcurrentVideoJobs: 2,
    maxVideoPeriodHours: 24,
    maxStoredVideos: 5,
    maxExportsPerMonth: 4,
    supportChannels: ["EMAIL"],
    validityDays: 365,
    isCustom: false,
    isActive: true,
    description: null,
    ...overrides,
  };
}

function makeSubscription(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    clientId: "client-1",
    planId: "plan-1",
    status: "ACTIVE",
    startsAt: new Date("2026-01-01T00:00:00Z"),
    endsAt: new Date("2027-01-01T00:00:00Z"),
    graceEndsAt: null,
    plan: makePlan(),
    client: { id: "client-1", name: "Client Démo" },
    ...overrides,
  };
}

interface Counts {
  cameras?: number;
  videos?: number;
  exports?: number;
  storageBytes?: bigint | null;
}

function makePrisma(subscriptions: unknown[], counts: Counts = {}) {
  const {
    cameras = 0,
    videos = 0,
    exports: exportsCount = 0,
    storageBytes = 0n,
  } = counts;
  return {
    subscription: { findMany: jest.fn().mockResolvedValue(subscriptions) },
    camera: { count: jest.fn().mockResolvedValue(cameras) },
    timelapseVideo: { count: jest.fn().mockResolvedValue(videos) },
    exportRequest: { count: jest.fn().mockResolvedValue(exportsCount) },
    image: {
      aggregate: jest.fn().mockResolvedValue({ _sum: { sizeBytes: storageBytes } }),
    },
  } as unknown as PrismaService;
}

describe("QuotasService", () => {
  it("retourne un rapport vide quand aucun abonnement n'est actif", async () => {
    const service = new QuotasService(makePrisma([]));
    const report = await service.report(NOW);
    expect(report.clientsChecked).toBe(0);
    expect(report.exceedances).toEqual([]);
  });

  it("ne signale rien quand la consommation reste sous les limites", async () => {
    const prisma = makePrisma([makeSubscription()], {
      cameras: 3,
      videos: 2,
      exports: 1,
      storageBytes: 1_000_000_000n,
    });
    const service = new QuotasService(prisma);
    const report = await service.report(NOW);
    expect(report.clientsChecked).toBe(1);
    expect(report.exceedances).toEqual([]);
  });

  it("signale chaque métrique dépassée avec l'usage et la limite", async () => {
    const prisma = makePrisma([makeSubscription()], {
      cameras: 12,
      videos: 7,
      exports: 6,
      storageBytes: 60_000_000_000n,
    });
    const service = new QuotasService(prisma);
    const report = await service.report(NOW);
    const metrics = report.exceedances.map((e: QuotaExceedance) => e.metric).sort();
    expect(metrics).toEqual(["CAMERAS", "EXPORTS", "STORAGE", "VIDEOS"]);
    const storage = report.exceedances.find((e) => e.metric === "STORAGE")!;
    expect(storage.used).toBe(60_000_000_000);
    expect(storage.limit).toBe(50_000_000_000);
    expect(storage.clientName).toBe("Client Démo");
    expect(storage.planName).toBe("Premium");
  });

  it("ignore les métriques sans limite définie (offre illimitée)", async () => {
    const plan = makePlan({ maxCameras: null, storageQuotaBytes: null, maxStoredVideos: null, maxExportsPerMonth: null });
    const prisma = makePrisma(
      [makeSubscription({ plan })],
      { cameras: 999, videos: 999, exports: 999, storageBytes: 999_999_999_999n },
    );
    const service = new QuotasService(prisma);
    const report = await service.report(NOW);
    expect(report.exceedances).toEqual([]);
    // Aucune requête de comptage ne doit être lancée pour les métriques illimitées.
    expect((prisma.camera.count as jest.Mock)).not.toHaveBeenCalled();
    expect((prisma.image.aggregate as jest.Mock)).not.toHaveBeenCalled();
  });

  it("ne compte les exports que depuis le début du mois courant", async () => {
    const prisma = makePrisma([makeSubscription()], { exports: 5 });
    const service = new QuotasService(prisma);
    await service.report(NOW);
    const where = (prisma.exportRequest.count as jest.Mock).mock.calls[0][0].where;
    expect(where.createdAt.gte).toEqual(new Date(Date.UTC(2026, 11, 1)));
    expect(where.clientId).toBe("client-1");
  });
});

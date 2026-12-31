import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { CLIENT_VISIBLE_IMAGE } from "../../common/images/client-visible-images";
import { PrismaService } from "../../database/prisma.service";

export type PortalProfileRecord = {
  id: string;
  fullName: string;
  login: string;
  clientId: string | null;
  client: { code: string; name: string } | null;
};

export type PortalSubscriptionRecord = Prisma.SubscriptionGetPayload<{
  include: { plan: true };
}>;

export type PortalImageRecord = Prisma.ImageGetPayload<{
  include: { camera: { select: { name: true } } };
}>;

export type PortalExportRecord = Prisma.ExportRequestGetPayload<{
  include: { camera: { select: { name: true } } };
}>;

export type PortalProtectionRecord = Prisma.EvidenceProtectionGetPayload<{
  include: { camera: { select: { name: true } } };
}>;

export type PortalImageListInput = {
  clientId: string;
  cameraId?: string;
  from?: Date;
  to?: Date;
  retentionStart: Date;
  page: number;
  pageSize: number;
  order: "asc" | "desc";
};

export type PortalImagePageRecord = {
  items: PortalImageRecord[];
  total: number;
  earliestCapturedAt: Date | null;
  latestCapturedAt: Date | null;
};

export type PortalCameraCounts = {
  total: number;
  active: number;
  offline: number;
  pending: number;
};

export type PortalSummaryRecord = {
  cameras: PortalCameraCounts;
  imagesToday: number;
  imagesYesterday: number;
  storageUsedBytes: number;
  videosTotal: number;
  videosInProgress: number;
  requestsInProgress: number;
};

export type CreatePortalExportRecord = {
  clientId: string;
  cameraId: string;
  requestedById: string;
  periodStart: Date;
  periodEnd: Date;
  reason: string;
};

export type CreatePortalProtectionRecord = CreatePortalExportRecord;

const CAMERA_INCLUDE = { camera: { select: { name: true } } } as const;

@Injectable()
export class PortalRepository {
  constructor(private readonly prisma: PrismaService) {}

  findProfile(userId: string): Promise<PortalProfileRecord | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        login: true,
        clientId: true,
        client: { select: { code: true, name: true } },
      },
    });
  }

  findLatestSubscription(clientId: string): Promise<PortalSubscriptionRecord | null> {
    return this.prisma.subscription.findFirst({
      where: { clientId },
      include: { plan: true },
      orderBy: { startsAt: "desc" },
    });
  }

  /**
   * Caméra dont le client peut consulter les images : la sienne, ou une caméra qu'il a cédée
   * et dont les anciennes images sont encore conservées (CAM-07, PC-9). Les images restent
   * filtrées par client : il ne voit que celles reçues avant le transfert.
   */
  findViewableCamera(clientId: string, cameraId: string, now: Date) {
    return this.prisma.camera.findFirst({
      where: {
        id: cameraId,
        OR: [
          { clientId },
          {
            ownershipTransfers: {
              some: { fromClientId: clientId, oldImagesDeleteAt: { gt: now } },
            },
          },
        ],
      },
      select: { id: true },
    });
  }

  findCamera(clientId: string, cameraId: string) {
    return this.prisma.camera.findFirst({
      where: { id: cameraId, clientId },
      select: { id: true, name: true },
    });
  }

  async summary(
    clientId: string,
    retentionStart: Date,
    todayStart: Date,
    yesterdayStart: Date,
  ): Promise<PortalSummaryRecord> {
    const [
      cameraCounts,
      imagesToday,
      imagesYesterday,
      storage,
      videosTotal,
      videosInProgress,
      exportsInProgress,
      protectionsInProgress,
    ] = await Promise.all([
      this.prisma.camera.groupBy({
        by: ["status"],
        where: { clientId },
        _count: { _all: true },
      }),
      this.prisma.image.count({
        where: {
          clientId,
          ...CLIENT_VISIBLE_IMAGE,
          receivedAt: { gte: todayStart },
        },
      }),
      this.prisma.image.count({
        where: {
          clientId,
          ...CLIENT_VISIBLE_IMAGE,
          receivedAt: { gte: yesterdayStart, lt: todayStart },
        },
      }),
      this.prisma.image.aggregate({
        where: {
          clientId,
          status: "AVAILABLE",
          receivedAt: { gte: retentionStart },
        },
        _sum: { sizeBytes: true },
      }),
      this.prisma.timelapseVideo.count({
        where: { clientId, deletedAt: null },
      }),
      this.prisma.timelapseVideo.count({
        where: { clientId, status: { in: ["PENDING", "PROCESSING"] } },
      }),
      this.prisma.exportRequest.count({
        where: { clientId, status: { in: ["REQUESTED", "APPROVED", "PROCESSING"] } },
      }),
      this.prisma.evidenceProtection.count({
        where: {
          clientId,
          OR: [{ status: "REQUESTED" }, { status: "ACTIVE", renewalRequested: true }],
        },
      }),
    ]);

    const counts = new Map(cameraCounts.map((row) => [row.status, row._count._all]));
    return {
      cameras: {
        total: cameraCounts.reduce((total, row) => total + row._count._all, 0),
        active: counts.get("ACTIVE") ?? 0,
        offline: counts.get("OFFLINE") ?? 0,
        pending: counts.get("PENDING") ?? 0,
      },
      imagesToday,
      imagesYesterday,
      storageUsedBytes: storage._sum.sizeBytes ?? 0,
      videosTotal,
      videosInProgress,
      requestsInProgress: exportsInProgress + protectionsInProgress,
    };
  }

  async listImages(input: PortalImageListInput): Promise<PortalImagePageRecord> {
    const where: Prisma.ImageWhereInput = {
      clientId: input.clientId,
      ...CLIENT_VISIBLE_IMAGE,
      receivedAt: { gte: input.retentionStart },
      ...(input.cameraId ? { cameraId: input.cameraId } : {}),
      ...(input.from || input.to
        ? {
            capturedAt: {
              ...(input.from ? { gte: input.from } : {}),
              ...(input.to ? { lte: input.to } : {}),
            },
          }
        : {}),
    };

    const [items, total, bounds] = await Promise.all([
      this.prisma.image.findMany({
        where,
        include: CAMERA_INCLUDE,
        orderBy: { capturedAt: input.order },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
      }),
      this.prisma.image.count({ where }),
      this.prisma.image.aggregate({
        where,
        _min: { capturedAt: true },
        _max: { capturedAt: true },
      }),
    ]);

    return {
      items,
      total,
      earliestCapturedAt: bounds._min.capturedAt,
      latestCapturedAt: bounds._max.capturedAt,
    };
  }

  /**
   * Jours masqués ou archivés par HOMNET (CON-02) entre deux jours inclus, au format
   * AAAA-MM-JJ : la galerie les signale comme indisponibles, sans en montrer le contenu.
   */
  async unavailableDays(input: {
    clientId: string;
    cameraId?: string;
    fromDay: string;
    toDay: string;
  }): Promise<string[]> {
    const folders = await this.prisma.dayFolder.findMany({
      where: {
        clientId: input.clientId,
        ...(input.cameraId ? { cameraId: input.cameraId } : {}),
        visibility: { not: "VISIBLE" },
        deletedAt: null,
        day: {
          gte: new Date(`${input.fromDay}T00:00:00.000Z`),
          lte: new Date(`${input.toDay}T00:00:00.000Z`),
        },
      },
      select: { day: true },
      distinct: ["day"],
      orderBy: { day: "asc" },
      take: 100,
    });
    return folders.map((folder) => folder.day.toISOString().slice(0, 10));
  }

  findImagesForDownload(
    clientId: string,
    imageIds: bigint[],
    retentionStart: Date,
  ): Promise<PortalImageRecord[]> {
    return this.prisma.image.findMany({
      where: {
        clientId,
        id: { in: imageIds },
        ...CLIENT_VISIBLE_IMAGE,
        receivedAt: { gte: retentionStart },
      },
      include: CAMERA_INCLUDE,
      orderBy: { capturedAt: "asc" },
    });
  }

  /**
   * Images encore conservées sur la période, y compris celles qui ne sont plus dans l'espace
   * courant du client (dossiers archivés, au-delà de J7 ou J37) : ce sont précisément celles
   * qu'un export permet de récupérer (cahier des charges §10.6, CON-05).
   */
  countImagesInPeriod(clientId: string, cameraId: string, from: Date, to: Date): Promise<number> {
    return this.prisma.image.count({
      where: { clientId, cameraId, status: "AVAILABLE", capturedAt: { gte: from, lte: to } },
    });
  }

  listExports(clientId: string): Promise<PortalExportRecord[]> {
    return this.prisma.exportRequest.findMany({
      where: { clientId },
      include: CAMERA_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  /** Demandes d'export depuis une date ; les refusées et les échouées ne comptent pas. */
  countExportsSince(clientId: string, since: Date): Promise<number> {
    return this.prisma.exportRequest.count({
      where: { clientId, createdAt: { gte: since }, status: { notIn: ["REJECTED", "FAILED"] } },
    });
  }

  createExport(input: CreatePortalExportRecord): Promise<PortalExportRecord> {
    return this.prisma.exportRequest.create({
      data: {
        clientId: input.clientId,
        cameraId: input.cameraId,
        requestedById: input.requestedById,
        origin: "CLIENT_REQUEST",
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        reason: input.reason,
      },
      include: CAMERA_INCLUDE,
    });
  }

  findExport(clientId: string, id: string): Promise<PortalExportRecord | null> {
    return this.prisma.exportRequest.findFirst({
      where: { id, clientId },
      include: CAMERA_INCLUDE,
    });
  }

  listProtections(clientId: string): Promise<PortalProtectionRecord[]> {
    return this.prisma.evidenceProtection.findMany({
      where: { clientId },
      include: CAMERA_INCLUDE,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  createProtection(input: CreatePortalProtectionRecord): Promise<PortalProtectionRecord> {
    return this.prisma.evidenceProtection.create({
      data: {
        clientId: input.clientId,
        cameraId: input.cameraId,
        requestedById: input.requestedById,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        reason: input.reason,
      },
      include: CAMERA_INCLUDE,
    });
  }

  findProtection(clientId: string, id: string): Promise<PortalProtectionRecord | null> {
    return this.prisma.evidenceProtection.findFirst({
      where: { id, clientId },
      include: CAMERA_INCLUDE,
    });
  }

  async requestProtectionRenewal(
    clientId: string,
    id: string,
  ): Promise<PortalProtectionRecord | null> {
    const updated = await this.prisma.evidenceProtection.updateMany({
      where: {
        id,
        clientId,
        status: "ACTIVE",
        renewalRequested: false,
      },
      data: { renewalRequested: true },
    });
    if (updated.count === 0) return null;
    return this.prisma.evidenceProtection.findFirst({
      where: { id, clientId },
      include: CAMERA_INCLUDE,
    });
  }
}

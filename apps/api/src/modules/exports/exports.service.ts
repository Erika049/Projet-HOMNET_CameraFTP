import { Inject, Injectable } from "@nestjs/common";
import {
  EXPORT_DOWNLOAD_WINDOW_DAYS,
  type AdminExportResult,
  type CreateAdminExportInput,
  type DownloadLink,
  type ExportJobData,
} from "@camera-ftp/shared";
import { notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { EXPORT_JOB_QUEUE, type ExportJobQueue } from "./export-job.queue";
import { ExportWindowsService } from "./export-windows.service";

const DAY_MS = 86_400_000;
const DOWNLOAD_LINK_SECONDS = 3600;

/**
 * Exports côté HOMNET (CON-05, §10.6) : création d'un export pour le compte d'un
 * client (données archivées comprises), envoi en file de traitement et remise
 * sécurisée par lien signé de courte durée.
 */
@Injectable()
export class AdminExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly windows: ExportWindowsService,
    private readonly minio: MinioService,
    @Inject(EXPORT_JOB_QUEUE) private readonly jobs: ExportJobQueue,
  ) {}

  /** Exporte les images d'un client sur une période, y compris archivées. */
  async create(
    actor: AuthUser,
    input: CreateAdminExportInput,
    meta: RequestMeta,
  ): Promise<AdminExportResult> {
    const client = await this.prisma.client.findUnique({
      where: { id: input.clientId },
      select: { id: true, name: true },
    });
    if (!client) throw notFound("CLIENT_NOT_FOUND", "Le client est introuvable.");

    await this.windows.assertExportAllowed(client.id);

    if (input.cameraId) {
      const camera = await this.prisma.camera.findFirst({
        where: { id: input.cameraId, clientId: client.id },
        select: { id: true },
      });
      if (!camera) {
        throw unprocessable(
          "EXPORT_CAMERA_MISMATCH",
          "Cette caméra n'appartient pas au client choisi.",
        );
      }
    }

    const imageCount = await this.prisma.image.count({
      where: {
        clientId: client.id,
        cameraId: input.cameraId ?? undefined,
        status: "AVAILABLE",
        capturedAt: {
          gte: new Date(input.from),
          lte: new Date(input.to),
        },
        folder: { deletedAt: null },
      },
    });
    if (imageCount === 0) {
      throw unprocessable(
        "EXPORT_NO_IMAGES",
        "Aucune image disponible sur cette période pour ce client.",
      );
    }

    const now = new Date();
    const record = await this.prisma.exportRequest.create({
      data: {
        clientId: client.id,
        cameraId: input.cameraId ?? null,
        requestedById: actor.id,
        reviewedById: actor.id,
        origin: "ADMIN",
        periodStart: new Date(input.from),
        periodEnd: new Date(input.to),
        reason: input.reason ?? null,
        status: "APPROVED",
        reviewedAt: now,
      },
    });

    await this.jobs.enqueue({ exportRequestId: record.id } satisfies ExportJobData);

    await this.audit.record({
      action: "export.created",
      actor: actorOf(actor),
      meta,
      target: { type: "export_request", id: record.id, label: client.name },
      clientId: client.id,
      reason: input.reason ?? null,
      metadata: {
        origin: "ADMIN",
        from: record.periodStart.toISOString(),
        to: record.periodEnd.toISOString(),
        imageCount,
      },
    });

    return {
      id: record.id,
      clientId: record.clientId,
      cameraId: record.cameraId,
      periodStart: record.periodStart.toISOString(),
      periodEnd: record.periodEnd.toISOString(),
      reason: record.reason,
      status: record.status,
      origin: record.origin,
      createdAt: record.createdAt.toISOString(),
    };
  }

  /** Remise sécurisée : lien signé de courte durée vers l'archive préparée. */
  async downloadLink(
    actor: AuthUser,
    id: string,
    meta: RequestMeta,
  ): Promise<DownloadLink> {
    const record = await this.prisma.exportRequest.findUnique({ where: { id } });
    if (!record) throw notFound("EXPORT_NOT_FOUND", "Cette demande d'export est introuvable.");
    if (
      record.status !== "READY" ||
      !record.objectKey ||
      (record.downloadUntil && record.downloadUntil.getTime() <= Date.now())
    ) {
      throw unprocessable(
        "EXPORT_NOT_READY",
        "Cette archive n'est pas disponible au téléchargement.",
      );
    }

    const url = await this.minio.presignedGetUrl(record.objectKey, DOWNLOAD_LINK_SECONDS);
    await this.audit.record({
      action: "file.link_issued",
      actor: actorOf(actor),
      meta,
      clientId: record.clientId,
      target: { type: "export_request", id: record.id },
      metadata: { kind: "export", origin: record.origin },
    });

    return {
      url,
      fileName: `export-${record.id}.zip`,
      expiresAt: new Date(Date.now() + DOWNLOAD_LINK_SECONDS * 1000).toISOString(),
    };
  }

  /** Marque EXPIRED les archives dont la fenêtre de téléchargement est close. */
  async expireStale(now = new Date()): Promise<number> {
    const result = await this.prisma.exportRequest.updateMany({
      where: {
        status: "READY",
        downloadUntil: { lte: now },
      },
      data: { status: "EXPIRED" },
    });
    return result.count;
  }
}

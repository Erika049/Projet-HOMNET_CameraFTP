import { Injectable } from "@nestjs/common";
import type { AdminExportCreateInput, DownloadLink } from "@camera-ftp/shared";
import { notFound, unprocessable } from "../../common/errors";
import type { RequestMeta } from "../../common/request-meta";
import { PrismaService } from "../../database/prisma.service";
import { MinioStorageService } from "../../storage/minio-storage.service";
import { AuditService } from "../audit/audit.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { ExportWindowService } from "./export-window.service";

/**
 * Exports côté HOMNET (CON-05, PC-9) : création d'un export à la demande d'un client — y
 * compris résilié ou expiré, pendant sa fenêtre d'export — validé d'office, puis
 * téléchargement de l'archive depuis la console pour la remettre au client.
 */
@Injectable()
export class ExportsAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly windows: ExportWindowService,
    private readonly storage: MinioStorageService,
    private readonly audit: AuditService,
  ) {}

  async create(
    actor: AuthUser,
    input: AdminExportCreateInput,
    meta: RequestMeta,
  ): Promise<{ id: string }> {
    const now = new Date();
    const window = await this.windows.windowFor(input.clientId, input.cameraId, now);
    const from = new Date(input.from);
    const to = new Date(input.to);
    const images = await this.prisma.image.count({
      where: {
        clientId: input.clientId,
        ...(input.cameraId ? { cameraId: input.cameraId } : {}),
        status: "AVAILABLE",
        capturedAt: { gte: from, lte: to },
      },
    });
    if (images === 0) {
      throw unprocessable(
        "NO_IMAGES_IN_PERIOD",
        "Aucune image n'est conservée sur cette période pour ce client.",
      );
    }
    const record = await this.prisma.exportRequest.create({
      data: {
        clientId: input.clientId,
        cameraId: input.cameraId,
        requestedById: actor.id,
        reviewedById: actor.id,
        reviewedAt: now,
        origin: window.origin,
        periodStart: from,
        periodEnd: to,
        reason: input.reason,
        status: "APPROVED",
      },
      select: { id: true, camera: { select: { name: true } } },
    });
    await this.audit.record({
      action: "export.created",
      actor: actorOf(actor),
      meta,
      clientId: input.clientId,
      target: {
        type: "export_request",
        id: record.id,
        label: record.camera?.name ?? "Toutes les caméras",
      },
      reason: input.reason,
      metadata: {
        origin: window.origin,
        windowEndsAt: window.until?.toISOString() ?? null,
        from: input.from,
        to: input.to,
        images,
      },
    });
    return { id: record.id };
  }

  async downloadLink(actor: AuthUser, id: string, meta: RequestMeta): Promise<DownloadLink> {
    const record = await this.prisma.exportRequest.findUnique({
      where: { id },
      select: {
        id: true,
        clientId: true,
        status: true,
        objectKey: true,
        downloadUntil: true,
        periodStart: true,
        client: { select: { login: true } },
      },
    });
    if (!record) throw notFound("EXPORT_NOT_FOUND", "Demande d'export introuvable.");
    if (
      record.status !== "READY" ||
      !record.objectKey ||
      (record.downloadUntil && record.downloadUntil <= new Date())
    ) {
      throw unprocessable("EXPORT_NOT_READY", "Cette archive n'est pas disponible.");
    }
    const day = record.periodStart.toISOString().slice(0, 10);
    const link = await this.storage.downloadLink(
      record.objectKey,
      `export-${record.client.login}-${day}.zip`,
    );
    await this.audit.record({
      action: "file.link_issued",
      actor: actorOf(actor),
      meta,
      clientId: record.clientId,
      target: { type: "export_request", id: record.id },
      metadata: { kind: "export", console: true },
    });
    return link;
  }
}

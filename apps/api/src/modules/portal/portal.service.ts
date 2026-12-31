import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import {
  PORTAL_ARCHIVE_MAX_DAYS,
  PORTAL_DOWNLOAD_MAX_BYTES,
  PORTAL_RETENTION_STANDARD_DAYS,
  type PortalArchiveRequest,
  type PortalDownloadLink,
  type PortalEvidenceProtection,
  type PortalExportRequest,
  type PortalImagePage,
  type PortalImageQueryOutput,
  type PortalOffer,
  type PortalProfile,
  type PortalSummary,
  type PortalSupportContact,
} from "@camera-ftp/shared";
import type { ImageFormat } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type { Readable } from "node:stream";
import type { RequestMeta } from "../../common/request-meta";
import { AppException, forbidden, notFound, unprocessable } from "../../common/errors";
import { protectionPeriod } from "../admin/evidence-protection.service";
import { type NotifyInput, NotificationsService } from "../notifications/notifications.service";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { MinioStorageService } from "../../storage/minio-storage.service";
import { actorOf, type AuthUser } from "../identity/auth.decorators";
import { AuditService } from "../audit/audit.service";
import { createImagesArchive } from "./portal.archive";
import { PortalPresenter } from "./portal.presenter";
import { PortalRepository, type PortalExportRecord } from "./portal.repository";

const DOUALA_OFFSET_MS = 3_600_000;
const DAY_MS = 86_400_000;
const MAX_BIGINT = 9_223_372_036_854_775_807n;
const IMAGE_CONTENT_TYPES: Record<ImageFormat, string> = {
  JPEG: "image/jpeg",
  PNG: "image/png",
  BMP: "image/bmp",
  WEBP: "image/webp",
};

@Injectable()
export class PortalService {
  private readonly logger = new Logger(PortalService.name);

  constructor(
    private readonly repository: PortalRepository,
    private readonly presenter: PortalPresenter,
    private readonly storage: MinioStorageService,
    private readonly audit: AuditService,
    private readonly settings: PlatformSettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  async profile(user: AuthUser): Promise<PortalProfile> {
    const record = await this.repository.findProfile(user.id);
    if (!record?.clientId || !record.client) {
      throw forbidden("PORTAL_ACCESS_DENIED", "Ce compte n'est pas rattaché à un espace client.");
    }
    return { ...this.presenter.presentProfile(record), support: await this.supportContact() };
  }

  /** Contact affiché dans l'encart « Besoin d'aide ? » : géré dans /admin/parametres. */
  private async supportContact(): Promise<PortalSupportContact> {
    const [email, phone] = await Promise.all([
      this.settings.getString("platform.support_email", ""),
      this.settings.getString("platform.support_phone", ""),
    ]);
    return { email: email || null, phone: phone || null };
  }

  async summary(clientId: string): Promise<PortalSummary> {
    const retentionDays = await this.retentionDays(clientId);
    const now = new Date();
    const todayStart = startOfDoualaDay(now);
    const yesterdayStart = new Date(todayStart.getTime() - DAY_MS);
    const retentionStart = new Date(startOfDoualaDay(now).getTime() - retentionDays * DAY_MS);
    const record = await this.repository.summary(
      clientId,
      retentionStart,
      todayStart,
      yesterdayStart,
    );
    return this.presenter.presentSummary(record);
  }

  async offer(clientId: string): Promise<PortalOffer> {
    const subscription = await this.repository.findLatestSubscription(clientId);
    if (!subscription) {
      throw notFound("PORTAL_OFFER_NOT_FOUND", "Aucune offre n'est associée à cet espace client.");
    }
    const exportsThisMonth = await this.repository.countExportsSince(
      clientId,
      startOfDoualaMonth(new Date()),
    );
    return this.presenter.presentOffer(subscription, exportsThisMonth);
  }

  async images(clientId: string, query: PortalImageQueryOutput): Promise<PortalImagePage> {
    // Une caméra cédée reste consultable pour ses anciennes images jusqu'à J+30 (PC-9).
    if (query.cameraId) await this.assertViewableCamera(clientId, query.cameraId);
    const retentionDays = await this.retentionDays(clientId);
    const retentionStart = new Date(Date.now() - retentionDays * DAY_MS);
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    const [record, unavailableDays] = await Promise.all([
      this.repository.listImages({
        clientId,
        cameraId: query.cameraId,
        from,
        to,
        retentionStart,
        page: query.page,
        pageSize: query.pageSize,
        order: query.order,
      }),
      this.repository.unavailableDays({
        clientId,
        cameraId: query.cameraId,
        fromDay: doualaDayKey(from && from > retentionStart ? from : retentionStart),
        toDay: doualaDayKey(to ?? new Date()),
      }),
    ]);
    return this.presenter.presentImagePage(
      record,
      retentionDays,
      query.page,
      query.pageSize,
      unavailableDays,
    );
  }

  /**
   * Image d'origine pour l'affichage dans la galerie : mêmes règles que le téléchargement
   * (image du client, disponible, dans la durée de conservation de son offre). L'affichage
   * n'est pas audité image par image ; les téléchargements le sont.
   */
  async imageContent(
    clientId: string,
    imageId: string,
  ): Promise<{ stream: Readable; contentType: string }> {
    if (!/^\d{1,19}$/.test(imageId)) {
      throw notFound("IMAGE_NOT_FOUND", "Cette image est introuvable.");
    }
    const [numericId] = parseImageIds([imageId]);
    const retentionDays = await this.retentionDays(clientId);
    const [image] = await this.repository.findImagesForDownload(
      clientId,
      numericId === undefined ? [] : [numericId],
      new Date(Date.now() - retentionDays * DAY_MS),
    );
    if (!image) {
      throw notFound("IMAGE_NOT_FOUND", "Cette image est introuvable ou n'est plus conservée.");
    }
    return {
      stream: await this.openStoredImage(image.objectKey),
      contentType: IMAGE_CONTENT_TYPES[image.format],
    };
  }

  /** Fichier absent du stockage : 404 ; stockage injoignable : 503 (jamais une erreur 500). */
  private async openStoredImage(objectKey: string): Promise<Readable> {
    try {
      return await this.storage.getObject(objectKey);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code === "NoSuchKey" || code === "NotFound") {
        throw notFound("IMAGE_NOT_FOUND", "Le fichier de cette image est introuvable.");
      }
      throw new AppException(
        "STORAGE_UNAVAILABLE",
        "Les images sont momentanément indisponibles. Réessayez dans un instant.",
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  async downloadImages(
    clientId: string,
    userId: string,
    meta: RequestMeta,
    imageIds: string[],
  ): Promise<PortalDownloadLink> {
    const uniqueIds = [...new Set(imageIds)];
    const numericIds = parseImageIds(uniqueIds);
    const retentionDays = await this.retentionDays(clientId);
    const images = await this.repository.findImagesForDownload(
      clientId,
      numericIds,
      new Date(Date.now() - retentionDays * DAY_MS),
    );
    if (images.length !== uniqueIds.length) {
      throw notFound(
        "IMAGE_NOT_FOUND",
        "Certaines images sont introuvables ou ne sont plus conservées.",
      );
    }

    const totalBytes = images.reduce((total, image) => total + image.sizeBytes, 0);
    if (totalBytes > PORTAL_DOWNLOAD_MAX_BYTES) {
      throw unprocessable(
        "DOWNLOAD_TOO_LARGE",
        "La sélection est trop volumineuse. Téléchargez les images par lots plus petits.",
      );
    }

    let link: PortalDownloadLink;
    if (images.length === 1) {
      const image = images[0];
      if (!image) throw notFound("IMAGE_NOT_FOUND", "Cette image est introuvable.");
      link = await this.storage.downloadLink(image.objectKey, this.presenter.imageFileName(image));
    } else {
      const archive = await createImagesArchive(images, this.storage);
      const storageKey = `clients/${clientId}/downloads/${randomUUID()}.zip`;
      await this.storage.putObject(storageKey, archive, "application/zip");
      link = await this.storage.downloadLink(storageKey, this.presenter.archiveFileName(images));
    }

    await this.audit.recordSafely({
      action: "file.link_issued",
      actor: { userId, role: "CLIENT", label: "Client" },
      meta,
      clientId,
      metadata: { kind: "image", count: images.length },
    });

    return link;
  }

  async exports(clientId: string): Promise<PortalExportRequest[]> {
    const records = await this.repository.listExports(clientId);
    return Promise.all(
      records.map(async (record) =>
        this.presenter.presentExport(record, await this.exportUrl(record)),
      ),
    );
  }

  async createExport(
    clientId: string,
    user: AuthUser,
    meta: RequestMeta,
    input: PortalArchiveRequest,
  ): Promise<PortalExportRequest> {
    const camera = await this.assertCamera(clientId, input.cameraId);
    await this.assertExportQuota(clientId);
    await this.assertImagesInPeriod(clientId, input);
    const record = await this.repository.createExport({
      clientId,
      cameraId: input.cameraId,
      requestedById: user.id,
      periodStart: new Date(input.from),
      periodEnd: new Date(input.to),
      reason: input.reason,
    });

    await this.audit.recordSafely({
      action: "export.requested",
      actor: actorOf(user),
      meta,
      clientId,
      target: { type: "export_request", id: record.id, label: camera.name },
      reason: input.reason,
      metadata: {
        from: record.periodStart.toISOString(),
        to: record.periodEnd.toISOString(),
      },
    });
    // §14 : HOMNET est prévenu (console) ; le client garde une trace dans son espace.
    await this.notifySafely({
      event: "export.requested",
      clientId,
      payload: { cameraName: camera.name, period: protectionPeriod(record) },
    });

    return this.presenter.presentExport(record, null);
  }

  async downloadExport(
    clientId: string,
    id: string,
    userId: string,
    meta: RequestMeta,
  ): Promise<PortalDownloadLink> {
    const record = await this.repository.findExport(clientId, id);
    if (!record) throw notFound("EXPORT_NOT_FOUND", "Cette demande d'export est introuvable.");
    if (!isDownloadable(record)) {
      throw notFound("EXPORT_NOT_READY", "Cette archive n'est pas encore disponible.");
    }
    const link = await this.storage.downloadLink(
      record.objectKey!,
      this.presenter.exportFileName(record),
    );
    await this.audit.recordSafely({
      action: "file.link_issued",
      actor: { userId, role: "CLIENT", label: "Client" },
      meta,
      clientId,
      target: { type: "export_request", id: record.id },
      metadata: { kind: "export" },
    });
    return link;
  }

  async protections(clientId: string): Promise<PortalEvidenceProtection[]> {
    const records = await this.repository.listProtections(clientId);
    return records.map((record) => this.presenter.presentProtection(record));
  }

  async createProtection(
    clientId: string,
    user: AuthUser,
    meta: RequestMeta,
    input: PortalArchiveRequest,
  ): Promise<PortalEvidenceProtection> {
    const camera = await this.assertCamera(clientId, input.cameraId);
    await this.assertImagesInPeriod(clientId, input);
    const record = await this.repository.createProtection({
      clientId,
      cameraId: input.cameraId,
      requestedById: user.id,
      periodStart: new Date(input.from),
      periodEnd: new Date(input.to),
      reason: input.reason,
    });

    await this.audit.recordSafely({
      action: "evidence.protection_requested",
      actor: actorOf(user),
      meta,
      clientId,
      target: { type: "evidence_protection", id: record.id, label: camera.name },
      reason: input.reason,
      metadata: {
        from: record.periodStart.toISOString(),
        to: record.periodEnd.toISOString(),
      },
    });
    // PC-8 : HOMNET est prévenu (console) ; le client voit la protection provisoire dans son espace.
    await this.notifySafely({
      event: "evidence.requested",
      clientId,
      payload: { cameraName: camera.name, period: protectionPeriod(record) },
    });

    return this.presenter.presentProtection(record);
  }

  async renewProtection(
    clientId: string,
    id: string,
    user: AuthUser,
    meta: RequestMeta,
  ): Promise<PortalEvidenceProtection> {
    const current = await this.repository.findProtection(clientId, id);
    if (!current) {
      throw notFound("PROTECTION_NOT_FOUND", "Cette protection est introuvable.");
    }
    if (current.status !== "ACTIVE" || current.renewalRequested) {
      throw unprocessable(
        "PROTECTION_NOT_RENEWABLE",
        "Cette protection ne peut pas être renouvelée dans son état actuel.",
      );
    }

    const updated = await this.repository.requestProtectionRenewal(clientId, id);
    if (!updated) {
      throw unprocessable(
        "PROTECTION_NOT_RENEWABLE",
        "Cette protection ne peut pas être renouvelée dans son état actuel.",
      );
    }

    await this.audit.recordSafely({
      action: "evidence.renewal_requested",
      actor: actorOf(user),
      meta,
      clientId,
      target: { type: "evidence_protection", id: updated.id, label: updated.camera.name },
    });
    await this.notifySafely({
      event: "evidence.renewal_requested",
      clientId,
      payload: {
        cameraName: updated.camera.name,
        period: protectionPeriod(updated),
        protectedUntil: updated.protectedUntil
          ? new Intl.DateTimeFormat("fr-FR", {
              timeZone: "Africa/Douala",
              dateStyle: "long",
            }).format(updated.protectedUntil)
          : "-",
      },
    });

    return this.presenter.presentProtection(updated);
  }

  /** La demande est enregistrée et auditée : un échec d'envoi ne la fait pas échouer. */
  private async notifySafely(input: NotifyInput): Promise<void> {
    try {
      await this.notifications.notify(input);
    } catch (error) {
      this.logger.warn(`Notification ${input.event} non envoyée : ${(error as Error).message}`);
    }
  }

  /** Limite mensuelle de demandes d'export de l'offre (ABO-03, §13.4). */
  private async assertExportQuota(clientId: string): Promise<void> {
    const subscription = await this.repository.findLatestSubscription(clientId);
    const max = subscription?.plan.maxExportsPerMonth ?? null;
    if (max === null) return;
    const now = new Date();
    const used = await this.repository.countExportsSince(clientId, startOfDoualaMonth(now));
    if (used >= max) {
      const next = new Intl.DateTimeFormat("fr-FR", {
        timeZone: "Africa/Douala",
        dateStyle: "long",
      }).format(startOfNextDoualaMonth(now));
      throw unprocessable(
        "EXPORT_MONTHLY_LIMIT",
        `Votre offre permet ${max} demande${max > 1 ? "s" : ""} d'export par mois, déjà utilisée${max > 1 ? "s" : ""} ce mois-ci. Prochaine demande possible le ${next}.`,
      );
    }
  }

  private async retentionDays(clientId: string): Promise<number> {
    const subscription = await this.repository.findLatestSubscription(clientId);
    if (!subscription) return PORTAL_RETENTION_STANDARD_DAYS;
    return Math.max(0, subscription.plan.retentionDays + subscription.plan.extendedRetentionDays);
  }

  private async assertViewableCamera(clientId: string, cameraId: string): Promise<void> {
    const camera = await this.repository.findViewableCamera(clientId, cameraId, new Date());
    if (!camera) {
      throw notFound("CAMERA_NOT_FOUND", "Cette caméra est introuvable.");
    }
  }

  private async assertCamera(clientId: string, cameraId: string): Promise<{ name: string }> {
    const camera = await this.repository.findCamera(clientId, cameraId);
    if (!camera) {
      throw notFound("CAMERA_NOT_FOUND", "Cette caméra est introuvable.");
    }
    return camera;
  }

  private async assertImagesInPeriod(clientId: string, input: PortalArchiveRequest): Promise<void> {
    const from = new Date(input.from);
    const to = new Date(input.to);
    const now = new Date();
    const earliest = startOfDoualaDay(new Date(now.getTime() - PORTAL_ARCHIVE_MAX_DAYS * DAY_MS));
    const latest = endOfDoualaDay(now);
    if (from < earliest || to > latest) {
      throw unprocessable(
        "PERIOD_OUT_OF_RANGE",
        "La période demandée doit rester dans les 90 derniers jours.",
      );
    }

    const count = await this.repository.countImagesInPeriod(clientId, input.cameraId, from, to);
    if (count === 0) {
      throw unprocessable(
        "NO_IMAGES_IN_PERIOD",
        "Aucune image n'est disponible sur cette période pour cette caméra.",
      );
    }
  }

  private async exportUrl(record: PortalExportRecord): Promise<string | null> {
    if (!isDownloadable(record)) return null;
    try {
      const link = await this.storage.downloadLink(
        record.objectKey!,
        this.presenter.exportFileName(record),
      );
      return link.url;
    } catch {
      return null;
    }
  }
}

function isDownloadable(record: PortalExportRecord): boolean {
  if (record.status !== "READY" || !record.objectKey) return false;
  return !record.downloadUntil || record.downloadUntil.getTime() > Date.now();
}

function parseImageIds(ids: string[]): bigint[] {
  try {
    return ids.map((id) => {
      const value = BigInt(id);
      if (value <= 0n || value > MAX_BIGINT) throw new RangeError("Image id out of range");
      return value;
    });
  } catch {
    throw notFound(
      "IMAGE_NOT_FOUND",
      "Certaines images sont introuvables ou ne sont plus conservées.",
    );
  }
}

/** Premier jour du mois à 00:00, heure de Douala. */
function startOfDoualaMonth(value: Date): Date {
  const local = new Date(value.getTime() + DOUALA_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - DOUALA_OFFSET_MS);
}

function startOfNextDoualaMonth(value: Date): Date {
  const local = new Date(value.getTime() + DOUALA_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1) - DOUALA_OFFSET_MS);
}

/** Jour calendaire à Douala (UTC+1), AAAA-MM-JJ, comme les dossiers du jour. */
function doualaDayKey(value: Date): string {
  return new Date(value.getTime() + DOUALA_OFFSET_MS).toISOString().slice(0, 10);
}

function startOfDoualaDay(value: Date): Date {
  const local = new Date(value.getTime() + DOUALA_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - DOUALA_OFFSET_MS,
  );
}

function endOfDoualaDay(value: Date): Date {
  return new Date(startOfDoualaDay(value).getTime() + DAY_MS - 1);
}

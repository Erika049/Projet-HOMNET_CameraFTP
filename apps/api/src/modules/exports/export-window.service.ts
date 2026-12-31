import { Injectable } from "@nestjs/common";
import { EXPORT_WINDOW_AFTER_EXPIRATION_DAYS } from "@camera-ftp/shared";
import type { ExportOrigin } from "@prisma/client";
import { notFound, unprocessable } from "../../common/errors";
import { PrismaService } from "../../database/prisma.service";

const DAY_MS = 86_400_000;

export interface ExportWindow {
  /** Cadre de l'export, enregistré avec la demande. */
  origin: ExportOrigin;
  /** Fin de la fenêtre d'export, ou null si le client est actif. */
  until: Date | null;
}

const formatDay = (at: Date) =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Douala", dateStyle: "long" }).format(at);

/**
 * Fenêtres d'export (PC-9, CON-05) :
 * - caméra transférée : les anciennes images restent exportables pour l'ancien propriétaire
 *   jusqu'à leur suppression à J+30 (CON-08) ;
 * - client résilié : 30 jours après la fermeture de l'accès (`clients.export_ends_at`) ;
 * - abonnement expiré : 90 jours après l'expiration ;
 * - sinon le client est actif et l'export suit la demande ordinaire.
 * Hors fenêtre, la création comme la validation d'un export sont refusées avec la date de fin.
 */
@Injectable()
export class ExportWindowService {
  constructor(private readonly prisma: PrismaService) {}

  async windowFor(
    clientId: string,
    cameraId: string | null,
    now: Date,
    ordinary: ExportOrigin = "ADMIN",
  ): Promise<ExportWindow> {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { status: true, exportEndsAt: true },
    });
    if (!client) throw notFound("CLIENT_NOT_FOUND", "Client introuvable.");

    if (cameraId) {
      const camera = await this.prisma.camera.findUnique({
        where: { id: cameraId },
        select: { clientId: true },
      });
      if (!camera) throw notFound("CAMERA_NOT_FOUND", "Caméra introuvable.");
      if (camera.clientId !== clientId) {
        const transfer = await this.prisma.cameraOwnershipTransfer.findFirst({
          where: { cameraId, fromClientId: clientId, oldImagesPurgedAt: null },
          orderBy: { transferredAt: "desc" },
          select: { oldImagesDeleteAt: true },
        });
        if (!transfer) {
          throw notFound("CAMERA_NOT_FOUND", "Cette caméra n'appartient pas à ce client.");
        }
        if (transfer.oldImagesDeleteAt <= now) {
          throw unprocessable(
            "EXPORT_WINDOW_CLOSED",
            `Les anciennes images de cette caméra ne sont plus exportables depuis le ${formatDay(transfer.oldImagesDeleteAt)}.`,
          );
        }
        return { origin: "OWNERSHIP_TRANSFER", until: transfer.oldImagesDeleteAt };
      }
    }

    if (client.status === "TERMINATED") {
      if (!client.exportEndsAt || client.exportEndsAt <= now) {
        throw unprocessable(
          "EXPORT_WINDOW_CLOSED",
          client.exportEndsAt
            ? `La fenêtre d'export après résiliation est close depuis le ${formatDay(client.exportEndsAt)}.`
            : "La fenêtre d'export après résiliation est close.",
        );
      }
      return { origin: "TERMINATION", until: client.exportEndsAt };
    }

    const subscription = await this.prisma.subscription.findFirst({
      where: { clientId },
      orderBy: { startsAt: "desc" },
      select: { status: true, graceEndsAt: true, endsAt: true, updatedAt: true },
    });
    if (subscription?.status === "EXPIRED") {
      const expiredAt = subscription.graceEndsAt ?? subscription.endsAt ?? subscription.updatedAt;
      const until = new Date(expiredAt.getTime() + EXPORT_WINDOW_AFTER_EXPIRATION_DAYS * DAY_MS);
      if (until <= now) {
        throw unprocessable(
          "EXPORT_WINDOW_CLOSED",
          `La fenêtre d'export après expiration de l'abonnement est close depuis le ${formatDay(until)}.`,
        );
      }
      return { origin: "EXPIRATION", until };
    }
    return { origin: ordinary, until: null };
  }
}

import { Injectable } from "@nestjs/common";
import { POST_EXPIRATION_EXPORT_DAYS } from "@camera-ftp/shared";
import { unprocessable } from "../../common/errors";
import { PrismaService } from "../../database/prisma.service";

const DAY_MS = 86_400_000;

/**
 * Fenêtres d'export (CON-05, PC-9) : après résiliation, le client dispose de la
 * fenêtre portée par `clients.export_ends_at` (30 jours) ; après expiration de
 * son abonnement, la demande reste possible 90 jours après la fin de la grâce
 * de conservation. Hors de ces fenêtres, HOMNET ne peut plus préparer
 * d'export : les données sont appelées à disparaître.
 */
@Injectable()
export class ExportWindowsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Fin de la fenêtre d'export, ou null si aucune fenêtre ne borne la demande. */
  async exportWindowEnd(clientId: string): Promise<Date | null> {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: {
        exportEndsAt: true,
        subscriptions: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { status: true, endsAt: true, graceEndsAt: true },
        },
      },
    });
    if (!client) return null;
    if (client.exportEndsAt) return client.exportEndsAt;

    const subscription = client.subscriptions[0];
    if (subscription?.status === "EXPIRED") {
      const base = subscription.graceEndsAt ?? subscription.endsAt;
      if (base) {
        return new Date(base.getTime() + POST_EXPIRATION_EXPORT_DAYS * DAY_MS);
      }
    }
    return null;
  }

  async assertExportAllowed(clientId: string, now = new Date()): Promise<void> {
    const end = await this.exportWindowEnd(clientId);
    if (end && end.getTime() <= now.getTime()) {
      throw unprocessable(
        "EXPORT_WINDOW_CLOSED",
        "La fenêtre d'export de ce client est close : les données sont appelées à être supprimées.",
      );
    }
  }
}

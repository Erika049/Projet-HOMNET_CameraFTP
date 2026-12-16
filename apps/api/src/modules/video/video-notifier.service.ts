import { Injectable, Logger } from "@nestjs/common";
import type { VideoEvent } from "@camera-ftp/shared";
import { PrismaService } from "../../database/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { VideoPresenter } from "./video.presenter";
import { videoInclude } from "./video.repository";

/**
 * Prévient le client à la fin d'une génération (cahier des charges §9.4) : vidéo prête (avec
 * l'avertissement des images manquantes, §9.6) ou échec avec son motif (et HOMNET en console,
 * pour le suivi des incidents, §11.5). L'état relu en base fait foi : un événement en retard
 * sur une vidéo supprimée ou relancée entre-temps n'envoie rien.
 */
@Injectable()
export class VideoNotifierService {
  private readonly logger = new Logger(VideoNotifierService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly presenter: VideoPresenter,
  ) {}

  async handle(event: VideoEvent): Promise<void> {
    const video = await this.prisma.timelapseVideo.findFirst({
      where: { id: event.requestId, deletedAt: null },
      include: videoInclude,
    });
    if (!video) return;

    const ready = video.status === "COMPLETED" || video.status === "COMPLETED_WITH_WARNINGS";
    if (event.kind === "READY" && !ready) return;
    if (event.kind === "FAILED" && video.status !== "FAILED") return;

    const warning = this.presenter.warningFor(video);
    await this.notifications.notify(
      event.kind === "READY"
        ? {
            event: "video.ready",
            clientId: video.clientId,
            payload: {
              videoName: video.name,
              cameraName: video.camera.name,
              period: formatPeriod(video.periodStart, video.periodEnd),
              warning: warning ?? "",
            },
            dedupeKey: `video:${video.id}`,
            dedupeWindowSeconds: 24 * 60 * 60,
          }
        : {
            event: "video.failed",
            clientId: video.clientId,
            payload: { videoName: video.name, reason: failureReason(warning) },
            dedupeKey: `video:${video.id}`,
            dedupeWindowSeconds: 24 * 60 * 60,
          },
    );
    this.logger.log(`Notification ${event.kind} envoyée pour la vidéo ${video.id}.`);
  }
}

/**
 * Motif repris dans le message d'échec, qui propose déjà de relancer la demande : l'invitation
 * à relancer et le point final du motif enregistré sont retirés pour ne pas les doubler.
 */
export function failureReason(message: string | null): string {
  return (message ?? "")
    .replace(/[\s;,]*vous (?:pouvez|pourrez) relancer la demande\.?\s*$/i, "")
    .replace(/\.\s*$/, "")
    .trim();
}

/** « 16/12/2026 08:00 → 09:10 », heure de Douala. */
export function formatPeriod(from: Date, to: Date): string {
  const day = (d: Date) => d.toLocaleDateString("fr-FR", { timeZone: "Africa/Douala" });
  const time = (d: Date) =>
    d.toLocaleTimeString("fr-FR", {
      timeZone: "Africa/Douala",
      hour: "2-digit",
      minute: "2-digit",
    });
  return day(from) === day(to)
    ? `${day(from)} ${time(from)} → ${time(to)}`
    : `${day(from)} ${time(from)} → ${day(to)} ${time(to)}`;
}

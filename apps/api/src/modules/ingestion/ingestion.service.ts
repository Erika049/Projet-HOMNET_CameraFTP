import { Inject, Injectable, Logger } from "@nestjs/common";
import type { ReceptionOutcome, TransferProtocol } from "@prisma/client";
import type { IngestionJobData, SftpgoUploadEvent } from "@camera-ftp/shared";
import { posix } from "node:path";
import { RedisService } from "../../common/redis/redis.service";
import { PrismaService } from "../../database/prisma.service";
import { CamerasRepository } from "../cameras/cameras.repository";
import { SFTPGO_CONFIG, type SftpgoConfig } from "../cameras/sftpgo.config";
import { INGESTION_JOB_QUEUE, type IngestionJobQueue } from "./ingestion.queue";

export type IngestionEventResult = "queued" | "rejected" | "duplicate";

/** Un événement SFTPGo déjà vu (même identifiant) est ignoré pendant 7 jours. */
const EVENT_DEDUP_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * Point d'entrée de la réception (CAM-03) : SFTPGo signale chaque dépôt d'une caméra. L'API
 * identifie l'émetteur par son compte de transfert, trace les dépôts refusés dans le journal de
 * réception et met les dépôts réussis en file pour les contrôles et le classement (worker).
 */
@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly cameras: CamerasRepository,
    @Inject(SFTPGO_CONFIG) private readonly sftpgo: SftpgoConfig,
    @Inject(INGESTION_JOB_QUEUE) private readonly queue: IngestionJobQueue,
  ) {}

  async handleUploadEvent(event: SftpgoUploadEvent): Promise<IngestionEventResult> {
    const dedupKey = `ingestion:event:${event.uid}`;
    const fresh = await this.redis.client.set(dedupKey, "1", "EX", EVENT_DEDUP_TTL_SECONDS, "NX");
    if (fresh !== "OK") return "duplicate";

    try {
      return await this.process(event);
    } catch (error) {
      // Traitement non abouti : l'événement pourra être rejoué.
      await this.redis.client.del(dedupKey);
      throw error;
    }
  }

  private async process(event: SftpgoUploadEvent): Promise<IngestionEventResult> {
    const receivedAt = nanosecondsToDate(event.timestamp);
    const filename = posix.basename(event.virtualPath).slice(0, 255) || event.virtualPath;
    const camera = await this.cameras.findByTransferUsername(event.username);
    const log = (outcome: ReceptionOutcome, reason: string) =>
      this.reject(event, {
        receivedAt,
        filename,
        outcome,
        reason,
        cameraId: camera?.cameraId ?? null,
        protocol: protocolOf(event.protocol, camera?.protocol),
      });

    if (!camera) return log("REJECTED_SENDER", "Compte de transfert inconnu.");
    if (event.status === 3) {
      return log("REJECTED_SIZE", "Refusé par le serveur de transfert : taille maximale dépassée.");
    }
    if (event.status === 2) {
      const detail = event.error ? ` (${event.error})` : "";
      return log("INCOMPLETE", `Dépôt interrompu ou en erreur${detail}`.slice(0, 255));
    }
    // Le fichier doit se trouver dans le dossier de la caméra émettrice, jamais ailleurs.
    const home = `${this.sftpgo.cameraHomePrefix}/${camera.cameraId}/`;
    if (!posix.normalize(event.fsPath).startsWith(home)) {
      return log("REJECTED_INVALID", "Fichier hors du dossier de la caméra.");
    }

    const job: IngestionJobData = {
      eventId: event.uid,
      cameraId: camera.cameraId,
      transferUsername: event.username,
      virtualPath: event.virtualPath,
      storagePath: posix.normalize(event.fsPath),
      sizeBytes: event.fileSize,
      protocol: event.protocol === "SFTP" ? "SFTP" : "FTP",
      receivedAt: receivedAt.toISOString(),
    };
    await this.queue.enqueue(job);
    return "queued";
  }

  private async reject(
    event: SftpgoUploadEvent,
    entry: {
      receivedAt: Date;
      filename: string;
      outcome: ReceptionOutcome;
      reason: string;
      cameraId: string | null;
      protocol: TransferProtocol | null;
    },
  ): Promise<IngestionEventResult> {
    await this.prisma.receptionLog.create({
      data: {
        receivedAt: entry.receivedAt,
        cameraId: entry.cameraId,
        transferUsername: event.username,
        filename: entry.filename,
        sizeBytes: BigInt(event.fileSize),
        protocol: entry.protocol,
        outcome: entry.outcome,
        reason: entry.reason,
      },
    });
    this.logger.warn(`Dépôt refusé (${entry.outcome}) pour le compte ${event.username}.`);
    return "rejected";
  }
}

function nanosecondsToDate(value: string): Date {
  return new Date(Number(BigInt(value) / 1_000_000n));
}

/** SFTPGo ne distingue pas FTP et FTPS : on reprend alors le protocole configuré de la caméra. */
function protocolOf(
  sftpgoProtocol: string,
  cameraProtocol: TransferProtocol | undefined,
): TransferProtocol | null {
  if (sftpgoProtocol === "SFTP") return "SFTP";
  if (sftpgoProtocol === "FTP") return cameraProtocol === "FTPS" ? "FTPS" : "FTP";
  return null;
}

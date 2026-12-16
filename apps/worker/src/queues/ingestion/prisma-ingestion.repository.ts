import type { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type {
  AcceptedImageRecord,
  IngestionContext,
  IngestionRepository,
  ReceptionLogEntry,
} from "./ingestion.processor";
import type { SweepRepository } from "./ingestion-sweep";

export class PrismaIngestionRepository implements IngestionRepository, SweepRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async loadContext(cameraId: string, at: Date): Promise<IngestionContext | null> {
    const camera = await this.prisma.camera.findUnique({
      where: { id: cameraId },
      select: {
        status: true,
        protocol: true,
        clientId: true,
        client: { select: { id: true, status: true, storagePrefix: true } },
      },
    });
    if (!camera) return null;

    const subscription = camera.clientId
      ? await this.prisma.subscription.findFirst({
          where: {
            clientId: camera.clientId,
            OR: [
              // Abonnement actif dont la période couvre la réception.
              {
                status: "ACTIVE",
                startsAt: { lte: at },
                OR: [{ endsAt: null }, { endsAt: { gt: at } }],
              },
              // Période de grâce non échue.
              { status: "GRACE_PERIOD", OR: [{ graceEndsAt: null }, { graceEndsAt: { gt: at } }] },
            ],
          },
          select: { plan: { select: { retentionDays: true, extendedRetentionDays: true } } },
          orderBy: { startsAt: "desc" },
        })
      : null;

    return {
      cameraStatus: camera.status,
      cameraProtocol: camera.protocol,
      client: camera.client,
      plan: subscription?.plan ?? null,
    };
  }

  async readSettings(keys: string[]): Promise<Record<string, unknown>> {
    const rows = await this.prisma.setting.findMany({
      where: { key: { in: keys } },
      select: { key: true, value: true },
    });
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  async findDuplicate(cameraId: string, sha256: string): Promise<{ receivedAt: Date } | null> {
    return this.prisma.image.findFirst({
      where: { cameraId, sha256, status: "AVAILABLE" },
      select: { receivedAt: true },
      orderBy: { receivedAt: "asc" },
    });
  }

  async logRejection(entry: ReceptionLogEntry): Promise<void> {
    await this.prisma.receptionLog.create({
      data: {
        receivedAt: entry.receivedAt,
        cameraId: entry.cameraId,
        transferUsername: entry.transferUsername,
        filename: entry.filename,
        sizeBytes: BigInt(entry.sizeBytes),
        protocol: entry.protocol,
        outcome: entry.outcome,
        reason: entry.reason,
        quarantineKey: entry.quarantineKey,
      },
    });
  }

  async objectKeyInUse(objectKey: string): Promise<boolean> {
    return (await this.prisma.image.count({ where: { objectKey } })) > 0;
  }

  async recordAccepted(
    record: AcceptedImageRecord,
  ): Promise<{ imageId: string; dayFolderId: string }> {
    return this.prisma.$transaction(async (tx) => {
      // Dossier du jour créé ou complété de façon atomique (dépôts simultanés de la caméra).
      const [folder] = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO day_folders (
          id, client_id, camera_id, day, image_count, total_bytes, first_image_at, last_image_at,
          current_until, extended_until, retention_ends_at, updated_at
        ) VALUES (
          ${randomUUID()}::uuid, ${record.clientId}::uuid, ${record.cameraId}::uuid,
          ${record.day}::date, 1, ${BigInt(record.sizeBytes)}, ${record.receivedAt},
          ${record.receivedAt}, ${record.retention.currentUntil}, ${record.retention.extendedUntil},
          ${record.retention.retentionEndsAt}, now()
        )
        ON CONFLICT (camera_id, client_id, day) DO UPDATE SET
          image_count = day_folders.image_count + 1,
          total_bytes = day_folders.total_bytes + EXCLUDED.total_bytes,
          first_image_at = LEAST(day_folders.first_image_at, EXCLUDED.first_image_at),
          last_image_at = GREATEST(day_folders.last_image_at, EXCLUDED.last_image_at),
          updated_at = now()
        RETURNING id::text AS id`;
      if (!folder) throw new Error("Dossier du jour non enregistré.");

      const image = await tx.image.create({
        data: {
          receivedAt: record.receivedAt,
          clientId: record.clientId,
          cameraId: record.cameraId,
          folderId: folder.id,
          capturedAt: record.capturedAt,
          originalFilename: record.originalFilename,
          objectKey: record.objectKey,
          format: record.format,
          width: record.width,
          height: record.height,
          sizeBytes: record.sizeBytes,
          sha256: record.sha256,
        },
        select: { id: true },
      });

      await tx.receptionLog.create({
        data: {
          receivedAt: record.receivedAt,
          cameraId: record.cameraId,
          transferUsername: record.transferUsername,
          filename: record.originalFilename,
          sizeBytes: BigInt(record.sizeBytes),
          protocol: record.protocol,
          outcome: "ACCEPTED",
          imageId: image.id,
        },
      });

      await tx.camera.updateMany({
        where: {
          id: record.cameraId,
          OR: [{ lastImageAt: null }, { lastImageAt: { lt: record.receivedAt } }],
        },
        data: { lastImageAt: record.receivedAt },
      });
      // Première image reçue : la caméra en attente devient active. Le retour d'une caméra
      // hors ligne est constaté par la détection d'inactivité de l'API (CAM-06), qui prévient
      // le client.
      await tx.camera.updateMany({
        where: { id: record.cameraId, status: "PENDING" },
        data: { status: "ACTIVE" },
      });

      return { imageId: image.id.toString(), dayFolderId: folder.id };
    });
  }

  async transferAccountOf(
    cameraId: string,
  ): Promise<{ username: string; protocol: string } | null> {
    const account = await this.prisma.transferAccount.findUnique({
      where: { cameraId },
      select: { username: true, camera: { select: { protocol: true } } },
    });
    return account ? { username: account.username, protocol: account.camera.protocol } : null;
  }
}

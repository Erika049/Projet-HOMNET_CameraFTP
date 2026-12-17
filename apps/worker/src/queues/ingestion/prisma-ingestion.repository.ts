import type { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import type {
  AcceptedImageRecord,
  IngestionContext,
  IngestionRepository,
  PlanLimitViolation,
  ReceptionLimits,
  ReceptionLogEntry,
  RecordAcceptedResult,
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
          select: {
            plan: {
              select: {
                retentionDays: true,
                extendedRetentionDays: true,
                minCaptureIntervalSec: true,
                maxImageWidth: true,
                maxImageHeight: true,
                storageQuotaBytes: true,
              },
            },
          },
          orderBy: { startsAt: "desc" },
        })
      : null;

    return {
      cameraStatus: camera.status,
      cameraProtocol: camera.protocol,
      client: camera.client,
      plan: subscription
        ? {
            ...subscription.plan,
            storageQuotaBytes:
              subscription.plan.storageQuotaBytes === null
                ? null
                : Number(subscription.plan.storageQuotaBytes),
          }
        : null,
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

  async isRecordedDeposit(deposit: {
    cameraId: string;
    sha256: string;
    receivedAt: Date;
    originalFilename: string;
  }): Promise<boolean> {
    const count = await this.prisma.image.count({
      where: {
        cameraId: deposit.cameraId,
        sha256: deposit.sha256,
        receivedAt: deposit.receivedAt,
        originalFilename: deposit.originalFilename,
      },
    });
    return count > 0;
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

  async findLimitViolation(
    record: Pick<AcceptedImageRecord, "clientId" | "cameraId" | "capturedAt" | "sizeBytes">,
    limits: ReceptionLimits,
  ): Promise<PlanLimitViolation | null> {
    return (await limitCheck(this.prisma, record, limits)).violation;
  }

  async recordAccepted(
    record: AcceptedImageRecord,
    limits: ReceptionLimits,
  ): Promise<RecordAcceptedResult> {
    return this.prisma.$transaction(async (tx) => {
      // Dépôts traités en parallèle (plusieurs caméras, rattrapage) : un seul à la fois par
      // client vérifie et consomme la fréquence et le quota de son offre.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`reception:${record.clientId}`}))`;
      const check = await limitCheck(tx, record, limits);
      if (check.violation) return { status: "LIMIT" as const, violation: check.violation };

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

      return {
        status: "ACCEPTED" as const,
        imageId: image.id.toString(),
        dayFolderId: folder.id,
        storageUsedBytes: check.usedBytes === null ? null : check.usedBytes + record.sizeBytes,
      };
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

type Queryable = Pick<PrismaClient, "$queryRaw">;

/**
 * Limites de l'offre (PC-2) pour une image sur le point d'être acceptée : une autre image de la
 * caméra prise moins de minIntervalMs avant ou après (les images d'un rattrapage arrivent dans
 * le désordre), puis stockage déjà utilisé sur la période de conservation du client.
 */
async function limitCheck(
  db: Queryable,
  record: Pick<AcceptedImageRecord, "clientId" | "cameraId" | "capturedAt" | "sizeBytes">,
  limits: ReceptionLimits,
): Promise<{ violation: PlanLimitViolation | null; usedBytes: number | null }> {
  if (limits.minIntervalMs > 0) {
    const from = new Date(record.capturedAt.getTime() - limits.minIntervalMs);
    const to = new Date(record.capturedAt.getTime() + limits.minIntervalMs);
    const [neighbour] = await db.$queryRaw<{ captured_at: Date }[]>`
      SELECT captured_at FROM images
      WHERE camera_id = ${record.cameraId}::uuid AND status = 'AVAILABLE'
        AND captured_at > ${from} AND captured_at < ${to}
      ORDER BY abs(extract(epoch FROM captured_at - ${record.capturedAt}::timestamptz))
      LIMIT 1`;
    if (neighbour) {
      return {
        violation: { kind: "RATE_LIMITED", neighbourCapturedAt: neighbour.captured_at },
        usedBytes: null,
      };
    }
  }
  if (!limits.storage) return { violation: null, usedBytes: null };
  const [usage] = await db.$queryRaw<{ used: bigint | null }[]>`
    SELECT SUM(total_bytes)::bigint AS used FROM day_folders
    WHERE client_id = ${record.clientId}::uuid AND deleted_at IS NULL
      AND day >= ${limits.storage.sinceDay}::date`;
  const usedBytes = Number(usage?.used ?? 0n);
  if (usedBytes + record.sizeBytes > limits.storage.quotaBytes) {
    return { violation: { kind: "STORAGE_QUOTA", usedBytes }, usedBytes };
  }
  return { violation: null, usedBytes };
}

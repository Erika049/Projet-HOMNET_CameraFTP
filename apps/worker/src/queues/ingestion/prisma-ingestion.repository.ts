import type { PrismaClient } from "@prisma/client";
import type {
  IngestionContext,
  IngestionRepository,
  ReceptionLogEntry,
} from "./ingestion.processor";

export class PrismaIngestionRepository implements IngestionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async loadContext(cameraId: string, at: Date): Promise<IngestionContext | null> {
    const camera = await this.prisma.camera.findUnique({
      where: { id: cameraId },
      select: {
        status: true,
        protocol: true,
        clientId: true,
        client: { select: { status: true } },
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
          select: { id: true },
        })
      : null;

    return {
      cameraStatus: camera.status,
      cameraProtocol: camera.protocol,
      clientStatus: camera.client?.status ?? null,
      subscriptionOpen: subscription !== null,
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
}

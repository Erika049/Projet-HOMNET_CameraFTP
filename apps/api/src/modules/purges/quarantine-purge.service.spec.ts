import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { MinioService } from "../../common/storage/minio.service";
import type { PrismaService } from "../../database/prisma.service";
import type { AuditService } from "../audit/audit.service";
import { QuarantinePurgeService } from "./quarantine-purge.service";

const NOW = new Date("2026-12-31T00:00:00.000Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);

function setup(objects: { key: string; lastModified: Date }[], retention: unknown = 30) {
  const prisma = { receptionLog: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) } };
  const storage = {
    listObjects: jest.fn(async function* () {
      yield* objects;
    }),
    removeObjectsOrThrow: jest.fn().mockResolvedValue(undefined),
  };
  const settings = {
    get: jest.fn((_key: string, fallback: unknown) => Promise.resolve(retention ?? fallback)),
  };
  const audit = { recordSafely: jest.fn().mockResolvedValue(undefined) };
  const service = new QuarantinePurgeService(
    prisma as unknown as PrismaService,
    storage as unknown as MinioService,
    settings as unknown as PlatformSettingsService,
    audit as unknown as AuditService,
  );
  return { service, prisma, storage, audit };
}

describe("QuarantinePurgeService", () => {
  it("supprime les fichiers plus anciens que la durée réglée et garde le journal", async () => {
    const { service, prisma, storage, audit } = setup([
      { key: "quarantine/cam/2026/11/01/a.jpg", lastModified: daysAgo(60) },
      { key: "quarantine/cam/2026/12/30/b.jpg", lastModified: daysAgo(1) },
      { key: "quarantine/cam/2026/12/01/c.jpg", lastModified: daysAgo(30.5) },
    ]);
    await expect(service.run(NOW)).resolves.toEqual({ retentionDays: 30, filesDeleted: 2 });
    expect(storage.listObjects).toHaveBeenCalledWith("quarantine/");
    expect(storage.removeObjectsOrThrow).toHaveBeenCalledWith([
      "quarantine/cam/2026/11/01/a.jpg",
      "quarantine/cam/2026/12/01/c.jpg",
    ]);
    expect(prisma.receptionLog.updateMany).toHaveBeenCalledWith({
      where: {
        quarantineKey: {
          in: ["quarantine/cam/2026/11/01/a.jpg", "quarantine/cam/2026/12/01/c.jpg"],
        },
      },
      data: { quarantineKey: null },
    });
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "reception.quarantine_purged",
        metadata: expect.objectContaining({ filesDeleted: 2, retentionDays: 30 }),
      }),
    );
  });

  it("applique la durée réglée dans les paramètres", async () => {
    const { service, storage } = setup(
      [{ key: "quarantine/cam/x.jpg", lastModified: daysAgo(8) }],
      7,
    );
    await expect(service.run(NOW)).resolves.toEqual({ retentionDays: 7, filesDeleted: 1 });
    expect(storage.removeObjectsOrThrow).toHaveBeenCalledTimes(1);
  });

  it("retombe sur 30 jours si le paramètre est invalide", async () => {
    const { service } = setup([{ key: "quarantine/cam/x.jpg", lastModified: daysAgo(8) }], "abc");
    await expect(service.run(NOW)).resolves.toEqual({ retentionDays: 30, filesDeleted: 0 });
  });

  it("ne touche à rien hors de la quarantaine et n'écrit pas d'audit sans suppression", async () => {
    const { service, storage, audit } = setup([]);
    await expect(service.run(NOW, "clients/")).rejects.toThrow("hors de la quarantaine");
    await service.run(NOW);
    expect(storage.removeObjectsOrThrow).not.toHaveBeenCalled();
    expect(audit.recordSafely).not.toHaveBeenCalled();
  });

  it("ne retire pas le lien du journal si MinIO échoue", async () => {
    const { service, prisma, storage } = setup([
      { key: "quarantine/cam/x.jpg", lastModified: daysAgo(40) },
    ]);
    storage.removeObjectsOrThrow.mockRejectedValueOnce(new Error("MinIO indisponible"));
    await expect(service.run(NOW)).rejects.toThrow("MinIO indisponible");
    expect(prisma.receptionLog.updateMany).not.toHaveBeenCalled();
  });
});

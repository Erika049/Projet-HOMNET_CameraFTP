import type { MinioService } from "../../common/storage/minio.service";
import type { PrismaService } from "../../database/prisma.service";
import type { AuditService } from "../audit/audit.service";
import { FormerImagesPurgeService } from "./former-images-purge.service";

const NOW = new Date("2027-01-20T10:00:00.000Z");
const TRANSFERRED = new Date("2026-12-16T10:00:00.000Z");

type ImageRow = {
  id: bigint;
  receivedAt: Date;
  capturedAt: Date | null;
  folderId: string;
  objectKey: string;
  thumbnailKey: string | null;
  compressedKey: string | null;
};

function image(id: number, at: string, extra: Partial<ImageRow> = {}): ImageRow {
  return {
    id: BigInt(id),
    receivedAt: new Date(at),
    capturedAt: null,
    folderId: "folder-1",
    objectKey: `clients/ancien/cam/${id}.jpg`,
    thumbnailKey: null,
    compressedKey: null,
    ...extra,
  };
}

function setup(opts: {
  cameraOwner?: string;
  fromClientId?: string | null;
  images?: ImageRow[];
  exportsInProgress?: number;
  protections?: { periodStart: Date; periodEnd: Date }[];
  removeFails?: boolean;
}) {
  let images = [...(opts.images ?? [])];
  const transfer = {
    id: "transfer-1",
    cameraId: "camera-1",
    fromClientId: opts.fromClientId === undefined ? "ancien" : opts.fromClientId,
    transferredAt: TRANSFERRED,
    oldImagesDeleteAt: new Date(TRANSFERRED.getTime() + 30 * 86_400_000),
    camera: { name: "Quai 2", clientId: opts.cameraOwner ?? "nouveau" },
  };
  const prisma = {
    cameraOwnershipTransfer: {
      findMany: jest.fn().mockResolvedValue([transfer]),
      update: jest.fn().mockResolvedValue({}),
    },
    exportRequest: { count: jest.fn().mockResolvedValue(opts.exportsInProgress ?? 0) },
    evidenceProtection: { findMany: jest.fn().mockResolvedValue(opts.protections ?? []) },
    image: {
      findMany: jest.fn(({ where }: { where: { id?: { gt: bigint } } }) =>
        Promise.resolve(images.filter((i) => !where.id || i.id > where.id.gt).slice(0, 500)),
      ),
      deleteMany: jest.fn(({ where }: { where: { id: { in: bigint[] } } }) => {
        const before = images.length;
        images = images.filter((i) => !where.id.in.includes(i.id));
        return Promise.resolve({ count: before - images.length });
      }),
      aggregate: jest.fn(({ where }: { where: { folderId: string } }) => {
        const left = images.filter((i) => i.folderId === where.folderId);
        return Promise.resolve({
          _count: { _all: left.length },
          _sum: { sizeBytes: left.length * 100 },
        });
      }),
    },
    dayFolder: { update: jest.fn().mockResolvedValue({}) },
  };
  const storage = {
    removeObjectsOrThrow: jest.fn(() =>
      opts.removeFails ? Promise.reject(new Error("MinIO indisponible")) : Promise.resolve(),
    ),
  };
  const audit = { recordSafely: jest.fn().mockResolvedValue(undefined) };
  const service = new FormerImagesPurgeService(
    prisma as unknown as PrismaService,
    storage as unknown as MinioService,
    audit as unknown as AuditService,
  );
  return { service, prisma, storage, audit, remaining: () => images };
}

describe("FormerImagesPurgeService (CON-08)", () => {
  it("supprime fichiers et lignes des images d'avant transfert, solde le dossier et marque le transfert", async () => {
    const { service, prisma, storage, audit, remaining } = setup({
      images: [
        image(1, "2026-12-15T08:00:00Z", { thumbnailKey: "thumbs/1.jpg" }),
        image(2, "2026-12-15T08:01:00Z", { compressedKey: "compressed/2.jpg" }),
      ],
    });
    const [report] = await service.run(NOW);
    expect(report).toEqual({
      transferId: "transfer-1",
      outcome: "PURGED",
      imagesDeleted: 2,
      imagesProtected: 0,
    });
    expect(storage.removeObjectsOrThrow).toHaveBeenCalledWith([
      "clients/ancien/cam/1.jpg",
      "thumbs/1.jpg",
      "clients/ancien/cam/2.jpg",
      "compressed/2.jpg",
    ]);
    expect(remaining()).toHaveLength(0);
    expect(prisma.dayFolder.update).toHaveBeenCalledWith({
      where: { id: "folder-1" },
      data: { imageCount: 0, totalBytes: 0n, deletedAt: NOW, retentionStage: "DELETED" },
    });
    expect(prisma.cameraOwnershipTransfer.update).toHaveBeenCalledWith({
      where: { id: "transfer-1" },
      data: { oldImagesPurgedAt: NOW },
    });
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "camera.former_images_purged",
        clientId: "ancien",
        metadata: expect.objectContaining({ outcome: "PURGED", imagesDeleted: 2 }),
      }),
    );
  });

  it("ne cherche que les images de l'ancien propriétaire reçues avant le transfert", async () => {
    const { service, prisma } = setup({ images: [] });
    await service.run(NOW);
    expect(prisma.image.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clientId: "ancien", cameraId: "camera-1", receivedAt: { lt: TRANSFERRED } },
      }),
    );
    expect(prisma.cameraOwnershipTransfer.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { oldImagesDeleteAt: { lte: NOW }, oldImagesPurgedAt: null },
      }),
    );
  });

  it("garde les images protégées et retentera plus tard", async () => {
    const { service, prisma, remaining } = setup({
      images: [
        image(1, "2026-12-14T08:00:00Z"),
        image(2, "2026-12-15T08:00:00Z", { capturedAt: new Date("2026-12-15T07:59:00Z") }),
      ],
      protections: [
        {
          periodStart: new Date("2026-12-15T07:00:00Z"),
          periodEnd: new Date("2026-12-15T09:00:00Z"),
        },
      ],
    });
    const [report] = await service.run(NOW);
    expect(report).toMatchObject({ outcome: "PARTIAL", imagesDeleted: 1, imagesProtected: 1 });
    expect(remaining().map((i) => i.id)).toEqual([2n]);
    expect(prisma.cameraOwnershipTransfer.update).not.toHaveBeenCalled();
    expect(prisma.dayFolder.update).toHaveBeenCalledWith({
      where: { id: "folder-1" },
      data: { imageCount: 1, totalBytes: 100n },
    });
  });

  it("attend la fin d'un export en cours sans rien supprimer", async () => {
    const { service, prisma, storage } = setup({
      images: [image(1, "2026-12-15T08:00:00Z")],
      exportsInProgress: 1,
    });
    const [report] = await service.run(NOW);
    expect(report?.outcome).toBe("POSTPONED");
    expect(storage.removeObjectsOrThrow).not.toHaveBeenCalled();
    expect(prisma.image.deleteMany).not.toHaveBeenCalled();
    expect(prisma.cameraOwnershipTransfer.update).not.toHaveBeenCalled();
  });

  it("ne supprime rien si la caméra est revenue à l'ancien propriétaire", async () => {
    const { service, prisma, storage } = setup({
      cameraOwner: "ancien",
      images: [image(1, "2026-12-15T08:00:00Z")],
    });
    const [report] = await service.run(NOW);
    expect(report?.outcome).toBe("RETURNED");
    expect(storage.removeObjectsOrThrow).not.toHaveBeenCalled();
    expect(prisma.cameraOwnershipTransfer.update).toHaveBeenCalled();
  });

  it("ne retire aucune ligne si MinIO refuse la suppression des fichiers", async () => {
    const { service, prisma, remaining } = setup({
      images: [image(1, "2026-12-15T08:00:00Z")],
      removeFails: true,
    });
    const [report] = await service.run(NOW);
    expect(report?.outcome).toBe("FAILED");
    expect(prisma.image.deleteMany).not.toHaveBeenCalled();
    expect(remaining()).toHaveLength(1);
    expect(prisma.cameraOwnershipTransfer.update).not.toHaveBeenCalled();
  });

  it("marque purgé un transfert sans ancien propriétaire", async () => {
    const { service, prisma } = setup({ fromClientId: null });
    const [report] = await service.run(NOW);
    expect(report?.outcome).toBe("PURGED");
    expect(prisma.image.findMany).not.toHaveBeenCalled();
    expect(prisma.cameraOwnershipTransfer.update).toHaveBeenCalled();
  });
});

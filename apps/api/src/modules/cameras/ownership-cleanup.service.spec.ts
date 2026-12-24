import type { PrismaService } from "../../database/prisma.service";
import type { MinioService } from "../../common/storage/minio.service";
import type { AuditService } from "../audit/audit.service";
import { OwnershipCleanupService } from "./ownership-cleanup.service";

const NOW = new Date("2026-12-15T12:00:00Z");
const TRANSFERRED_AT = new Date("2026-11-01T00:00:00Z");

function makeTransfer(overrides: Record<string, unknown> = {}) {
  return {
    id: "t1",
    cameraId: "cam-1",
    fromClientId: "old-client",
    toClientId: "new-client",
    transferredAt: TRANSFERRED_AT,
    camera: { id: "cam-1", name: "Entrée" },
    fromClient: { id: "old-client", name: "Ancien Client" },
    toClient: { name: "Nouveau Client" },
    ...overrides,
  };
}

function makeDeps(transfers: unknown[], images: unknown[] = []) {
  const prisma = {
    cameraOwnershipTransfer: {
      findMany: jest.fn().mockResolvedValue(transfers),
      update: jest.fn().mockResolvedValue({}),
    },
    image: {
      findMany: jest.fn().mockResolvedValue(images),
      deleteMany: jest.fn().mockResolvedValue({ count: images.length }),
      count: jest.fn().mockResolvedValue(0),
    },
    dayFolder: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const minio = { removeObject: jest.fn().mockResolvedValue(undefined) };
  const audit = { recordSafely: jest.fn().mockResolvedValue(undefined) };
  return { prisma, minio, audit };
}

function makeService(deps: ReturnType<typeof makeDeps>) {
  return new OwnershipCleanupService(
    deps.prisma as unknown as PrismaService,
    deps.minio as unknown as MinioService,
    deps.audit as unknown as AuditService,
  );
}

describe("OwnershipCleanupService", () => {
  it("ne traite que les transferts dont le délai J+30 est échu", async () => {
    const deps = makeDeps([]);
    await makeService(deps).run(NOW);
    const where = deps.prisma.cameraOwnershipTransfer.findMany.mock.calls[0][0].where;
    expect(where.oldImagesDeleteAt.lte).toEqual(NOW);
    expect(where.oldImagesDeletedAt).toBeNull();
  });

  it("supprime images et objets MinIO de l'ancien client avant le transfert", async () => {
    const images = [
      {
        id: 1n,
        receivedAt: new Date("2026-10-20T00:00:00Z"),
        folderId: "f1",
        objectKey: "k1.jpg",
        thumbnailKey: "k1.t.jpg",
        compressedKey: null,
      },
    ];
    const deps = makeDeps([makeTransfer()], images);
    const result = await makeService(deps).run(NOW);

    expect(result.imagesDeleted).toBe(1);
    expect(result.objectsDeleted).toBe(2);
    expect(deps.minio.removeObject).toHaveBeenCalledWith("k1.jpg");
    expect(deps.minio.removeObject).toHaveBeenCalledWith("k1.t.jpg");
    expect(deps.prisma.image.deleteMany).toHaveBeenCalledWith({
      where: {
        clientId: "old-client",
        cameraId: "cam-1",
        receivedAt: { lt: TRANSFERRED_AT },
      },
    });
    // Le dossier soldé est marqué DELETED.
    expect(deps.prisma.dayFolder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ retentionStage: "DELETED" }),
      }),
    );
    // Transfert marqué traité + audit.
    expect(deps.prisma.cameraOwnershipTransfer.update).toHaveBeenCalledWith({
      where: { id: "t1" },
      data: { oldImagesDeletedAt: NOW },
    });
    expect(deps.audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({ action: "camera.transfer.cleanup" }),
    );
  });

  it("ne touche pas aux images postérieures au transfert ni aux autres clients", async () => {
    const deps = makeDeps([makeTransfer()], []);
    await makeService(deps).run(NOW);
    const where = deps.prisma.image.findMany.mock.calls[0][0].where;
    expect(where.clientId).toBe("old-client");
    expect(where.receivedAt.lt).toEqual(TRANSFERRED_AT);
    expect(deps.prisma.image.deleteMany).not.toHaveBeenCalled();
  });

  it("marque le transfert traité même sans image à purger", async () => {
    const deps = makeDeps([makeTransfer()], []);
    const result = await makeService(deps).run(NOW);
    expect(result.transfersProcessed).toBe(1);
    expect(deps.prisma.cameraOwnershipTransfer.update).toHaveBeenCalled();
  });

  it("isole les erreurs : un transfert en échec ne bloque pas les autres", async () => {
    const deps = makeDeps([makeTransfer(), makeTransfer({ id: "t2" })], []);
    deps.prisma.image.findMany
      .mockRejectedValueOnce(new Error("DB down"))
      .mockResolvedValueOnce([]);
    const result = await makeService(deps).run(NOW);
    expect(result.transfersProcessed).toBe(1);
  });
});

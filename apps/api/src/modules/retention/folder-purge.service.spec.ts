import type { ArchiveFolder } from "@camera-ftp/shared";
import type { PrismaService } from "../../database/prisma.service";
import type { MinioService } from "../../common/storage/minio.service";
import type { AuditService } from "../audit/audit.service";
import type { AuthUser } from "../identity/auth.decorators";
import type { RetentionAdminService } from "./retention.service";
import { FolderPurgeService } from "./folder-purge.service";

const NOW = new Date("2026-12-15T12:00:00Z");
const FOLDER_ID = "417c4736-f076-4235-b613-bd2827694009";
const DAY = new Date("2026-11-01T00:00:00Z");

const USER = { id: "u1", role: "SUPER_ADMIN", clientId: null } as unknown as AuthUser;

function makeFolder(overrides: Record<string, unknown> = {}) {
  return {
    id: FOLDER_ID,
    clientId: "client-1",
    cameraId: "camera-1",
    day: DAY,
    deletedAt: null,
    retentionStage: "GRACE",
    retentionEndsAt: new Date("2026-12-01T00:00:00Z"), // échue
    graceEndsAt: new Date("2026-12-08T00:00:00Z"), // échue aussi
    imageCount: 2,
    totalBytes: 1000n,
    visibility: "VISIBLE",
    currentUntil: new Date("2026-11-08T00:00:00Z"),
    extendedUntil: null,
    camera: { id: "camera-1", name: "Entrée" },
    client: { id: "client-1", name: "Client Démo" },
    ...overrides,
  };
}

function makeDeps(folder: unknown, exports: unknown[] = [], evidence: unknown = null) {
  const prisma = {
    dayFolder: {
      findUnique: jest.fn().mockResolvedValue(folder),
      update: jest.fn().mockResolvedValue(folder),
    },
    exportRequest: { findMany: jest.fn().mockResolvedValue(exports) },
    evidenceProtection: { findFirst: jest.fn().mockResolvedValue(evidence) },
    image: {
      findMany: jest.fn().mockResolvedValue([
        { objectKey: "k1.jpg", thumbnailKey: "k1.t.jpg", compressedKey: "k1.c.jpg" },
        { objectKey: "k2.jpg", thumbnailKey: null, compressedKey: null },
      ]),
      deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
  };
  const minio = { removeObject: jest.fn().mockResolvedValue(undefined) };
  const retention = {
    getFolder: jest.fn().mockResolvedValue({ id: FOLDER_ID } as ArchiveFolder),
  };
  const audit = { record: jest.fn().mockResolvedValue("ref-1") };
  return { prisma, minio, retention, audit };
}

function makeService(deps: ReturnType<typeof makeDeps>) {
  return new FolderPurgeService(
    deps.prisma as unknown as PrismaService,
    deps.minio as unknown as MinioService,
    deps.retention as unknown as RetentionAdminService,
    deps.audit as unknown as AuditService,
  );
}

describe("FolderPurgeService.check", () => {
  it("autorise la suppression quand rien ne bloque et la conservation est échue", async () => {
    const deps = makeDeps(makeFolder());
    const check = await makeService(deps).check(FOLDER_ID);
    expect(check.canDelete).toBe(true);
    expect(check.retentionOver).toBe(true);
    expect(check.blockers).toEqual([]);
  });

  it("bloque si un export couvre la journée du dossier", async () => {
    const deps = makeDeps(makeFolder(), [
      { id: "e1", status: "READY", downloadUntil: new Date("2026-12-20T00:00:00Z") },
    ]);
    const check = await makeService(deps).check(FOLDER_ID, NOW);
    expect(check.canDelete).toBe(false);
    expect(check.blockers[0]).toContain("export");
  });

  it("ne bloque pas sur un export dont la fenêtre de téléchargement est close", async () => {
    const deps = makeDeps(makeFolder(), [
      { id: "e1", status: "READY", downloadUntil: new Date("2026-12-01T00:00:00Z") },
    ]);
    const check = await makeService(deps).check(FOLDER_ID, NOW);
    expect(check.canDelete).toBe(true);
  });

  it("bloque si une protection des preuves active couvre le dossier", async () => {
    const deps = makeDeps(makeFolder(), [], { id: "p1" });
    const check = await makeService(deps).check(FOLDER_ID);
    expect(check.canDelete).toBe(false);
    expect(check.blockers[0]).toContain("Protection des preuves");
  });

  it("signale la conservation non échue sans la bloquer", async () => {
    const deps = makeDeps(
      makeFolder({ retentionEndsAt: new Date("2027-01-01T00:00:00Z"), graceEndsAt: null }),
    );
    const check = await makeService(deps).check(FOLDER_ID);
    expect(check.canDelete).toBe(true);
    expect(check.retentionOver).toBe(false);
  });
});

describe("FolderPurgeService.purge", () => {
  it("efface les objets MinIO, les images, marque le dossier et audite", async () => {
    const deps = makeDeps(makeFolder());
    const service = makeService(deps);
    await service.purge(USER, FOLDER_ID, undefined, { ip: null, userAgent: "test", requestId: null });

    // 3 clés pour la 1re image + 1 pour la 2e
    expect(deps.minio.removeObject).toHaveBeenCalledTimes(4);
    expect(deps.minio.removeObject).toHaveBeenCalledWith("k1.jpg");
    expect(deps.minio.removeObject).toHaveBeenCalledWith("k1.c.jpg");
    expect(deps.prisma.image.deleteMany).toHaveBeenCalledWith({ where: { folderId: FOLDER_ID } });
    expect(deps.prisma.dayFolder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ retentionStage: "DELETED" }),
      }),
    );
    expect(deps.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "archive.folder.purge",
        clientId: "client-1",
      }),
    );
  });

  it("refuse la purge si un blocage existe", async () => {
    const deps = makeDeps(makeFolder(), [], { id: "p1" });
    const service = makeService(deps);
    await expect(
      service.purge(USER, FOLDER_ID, "motif", { ip: null, userAgent: "t", requestId: null }),
    ).rejects.toMatchObject({ code: "FOLDER_DELETE_BLOCKED" });
    expect(deps.minio.removeObject).not.toHaveBeenCalled();
  });

  it("exige un motif de dérogation si la conservation n'est pas échue", async () => {
    const folder = makeFolder({
      retentionEndsAt: new Date("2027-01-01T00:00:00Z"),
      graceEndsAt: null,
    });
    const deps = makeDeps(folder);
    const service = makeService(deps);

    await expect(
      service.purge(USER, FOLDER_ID, undefined, { ip: null, userAgent: "t", requestId: null }),
    ).rejects.toMatchObject({ code: "FOLDER_RETENTION_RUNNING" });

    await service.purge(USER, FOLDER_ID, "Litige client en cours", {
      ip: null,
      userAgent: "t",
      requestId: null,
    });
    expect(deps.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "Litige client en cours" }),
    );
  });
});

import type { AuthUser } from "../identity/auth.decorators";
import type { PrismaService } from "../../database/prisma.service";
import { AdminSearchService } from "./search.service";

const ADMIN: AuthUser = {
  id: "u1",
  login: "admin",
  displayName: "Admin",
  role: "ADMIN",
  clientId: null,
  mustChangePassword: false,
};
const SUPPORT: AuthUser = { ...ADMIN, id: "u2", role: "SUPPORT" };

function createPrismaMock() {
  return {
    client: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn() },
    camera: { findMany: jest.fn().mockResolvedValue([]) },
    dayFolder: { findMany: jest.fn().mockResolvedValue([]) },
    exportRequest: { findMany: jest.fn().mockResolvedValue([]) },
    evidenceProtection: { findMany: jest.fn().mockResolvedValue([]) },
    timelapseVideo: { findMany: jest.fn().mockResolvedValue([]) },
  };
}

function createService(prisma: ReturnType<typeof createPrismaMock>) {
  return new AdminSearchService(prisma as unknown as PrismaService);
}

describe("AdminSearchService (ADM-03)", () => {
  beforeEach(() => jest.clearAllMocks());

  it("renvoie des groupes vides sous 2 caractères", async () => {
    const prisma = createPrismaMock();
    const service = createService(prisma);

    const result = await service.search(ADMIN, " a ");

    expect(result).toEqual({ clients: [], cameras: [], folders: [], requests: [], videos: [] });
    expect(prisma.client.findMany).not.toHaveBeenCalled();
  });

  it("interroge tous les groupes pour un ADMIN", async () => {
    const prisma = createPrismaMock();
    prisma.client.findMany.mockResolvedValue([
      {
        id: "c1",
        code: "CLI-0001",
        name: "BTP Ndjock",
        contactName: null,
        email: "btp@test.cm",
        phone: "+237600000000",
        login: "btp",
        status: "ACTIVE",
      },
    ]);
    const service = createService(prisma);

    const result = await service.search(ADMIN, "ndjock");

    expect(prisma.client.findMany).toHaveBeenCalled();
    expect(prisma.camera.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.dayFolder.findMany).toHaveBeenCalled();
    expect(prisma.exportRequest.findMany).toHaveBeenCalled();
    expect(prisma.evidenceProtection.findMany).toHaveBeenCalled();
    expect(prisma.timelapseVideo.findMany).toHaveBeenCalled();
    expect(result.clients[0]).toMatchObject({
      id: "c1",
      companyName: "BTP Ndjock",
      code: "CLI-0001",
    });
  });

  it("ne interroge que les groupes autorisés pour SUPPORT", async () => {
    const prisma = createPrismaMock();
    const service = createService(prisma);

    await service.search(SUPPORT, "cam");

    expect(prisma.client.findMany).toHaveBeenCalled(); // clients.read
    expect(prisma.camera.findMany).toHaveBeenCalled(); // cameras.read
    expect(prisma.timelapseVideo.findMany).toHaveBeenCalled(); // cameras.read
    expect(prisma.dayFolder.findMany).not.toHaveBeenCalled(); // archives.manage absent
    expect(prisma.exportRequest.findMany).not.toHaveBeenCalled(); // exports.validate absent
    expect(prisma.evidenceProtection.findMany).not.toHaveBeenCalled();
  });

  it("fusionne exports et preuves triés par date et convertit les tailles", async () => {
    const prisma = createPrismaMock();
    prisma.exportRequest.findMany.mockResolvedValue([
      {
        id: "e1",
        status: "READY",
        periodStart: new Date("2026-12-01"),
        periodEnd: new Date("2026-12-05"),
        createdAt: new Date("2026-12-10"),
        client: { name: "BTP" },
        camera: { name: "Entrée" },
      },
    ]);
    prisma.evidenceProtection.findMany.mockResolvedValue([
      {
        id: "p1",
        status: "ACTIVE",
        periodStart: new Date("2026-12-02"),
        periodEnd: new Date("2026-12-03"),
        createdAt: new Date("2026-12-12"),
        client: { name: "BTP" },
        camera: { name: "Entrée" },
      },
    ]);
    prisma.dayFolder.findMany.mockResolvedValue([
      {
        id: "f1",
        day: new Date("2026-12-04T00:00:00Z"),
        imageCount: 12,
        totalBytes: 1536n,
        client: { name: "BTP" },
        camera: { name: "Entrée" },
      },
    ]);
    const service = createService(prisma);

    const result = await service.search(ADMIN, "btp");

    expect(result.requests.map((r) => r.id)).toEqual(["p1", "e1"]);
    expect(result.requests[0]).not.toHaveProperty("createdAt");
    expect(result.folders[0]).toMatchObject({
      day: "2026-12-04",
      imageCount: 12,
      totalBytes: 1536,
    });
  });

  it("clientStorage agrège dossiers, images et volume", async () => {
    const prisma = createPrismaMock();
    prisma.client.findUnique.mockResolvedValue({ id: "c1" });
    prisma.dayFolder.findMany.mockResolvedValue([
      { imageCount: 10, totalBytes: 1000n },
      { imageCount: 5, totalBytes: 500n },
    ]);
    const service = createService(prisma);

    const summary = await service.clientStorage("c1");

    expect(summary).toEqual({ storageBytes: 1500, imageCount: 15, folderCount: 2 });
    expect(prisma.dayFolder.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clientId: "c1", deletedAt: null } }),
    );
  });

  it("clientStorage refuse un client inconnu", async () => {
    const prisma = createPrismaMock();
    prisma.client.findUnique.mockResolvedValue(null);
    const service = createService(prisma);

    await expect(service.clientStorage("inconnu")).rejects.toMatchObject({
      response: expect.objectContaining({ code: "CLIENT_NOT_FOUND" }),
    });
  });
});

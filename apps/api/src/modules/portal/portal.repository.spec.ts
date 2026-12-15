import type { PrismaService } from "../../database/prisma.service";
import { PortalRepository } from "./portal.repository";

const CLIENT_ID = "f66d7bd6-3854-4b11-ba58-493c4060300e";
const RETENTION_START = new Date("2026-12-08T00:00:00Z");

function makePrisma() {
  return {
    image: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue({ _min: {}, _max: {}, _sum: {} }),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    camera: { groupBy: jest.fn().mockResolvedValue([]) },
    timelapseVideo: { count: jest.fn().mockResolvedValue(0) },
  };
}

const EXPECTED_FOLDER = {
  visibility: "VISIBLE",
  deletedAt: null,
  retentionStage: { notIn: ["GRACE", "DELETED"] },
};

describe("PortalRepository — visibilité client des images (CON-02/CON-07)", () => {
  it("listeImages n'expose que les images de dossiers visibles, non supprimés, hors grâce", async () => {
    const prisma = makePrisma();
    const repo = new PortalRepository(prisma as unknown as PrismaService);

    await repo.listImages({
      clientId: CLIENT_ID,
      retentionStart: RETENTION_START,
      page: 1,
      pageSize: 20,
      order: "desc",
    });

    const where = prisma.image.findMany.mock.calls[0][0].where;
    expect(where.folder).toEqual(EXPECTED_FOLDER);
    expect(where.status).toBe("AVAILABLE");
  });

  it("findImagesForDownload applique le même filtre (téléchargement unitaire et ZIP)", async () => {
    const prisma = makePrisma();
    const repo = new PortalRepository(prisma as unknown as PrismaService);

    await repo.findImagesForDownload(CLIENT_ID, [1n, 2n], RETENTION_START);

    expect(prisma.image.findMany.mock.calls[0][0].where.folder).toEqual(EXPECTED_FOLDER);
  });

  it("countImagesInPeriod applique le même filtre", async () => {
    const prisma = makePrisma();
    const repo = new PortalRepository(prisma as unknown as PrismaService);
    const from = new Date("2026-12-01T00:00:00Z");
    const to = new Date("2026-12-05T00:00:00Z");

    await repo.countImagesInPeriod(CLIENT_ID, "cam-1", from, to, RETENTION_START);

    expect(prisma.image.count.mock.calls[0][0].where.folder).toEqual(EXPECTED_FOLDER);
  });

  it("summary applique le filtre au volume de stockage exposé", async () => {
    const prisma = makePrisma();
    const repo = new PortalRepository(prisma as unknown as PrismaService);

    await repo.summary(
      CLIENT_ID,
      RETENTION_START,
      new Date("2026-12-15T00:00:00Z"),
      new Date("2026-12-14T00:00:00Z"),
    );

    // imagesToday, imagesYesterday, storage : 3 appels image.count/aggregate
    const calls = [
      ...prisma.image.count.mock.calls,
      prisma.image.aggregate.mock.calls[0],
    ];
    for (const call of calls) {
      expect(call[0].where.folder).toEqual(EXPECTED_FOLDER);
    }
  });
});

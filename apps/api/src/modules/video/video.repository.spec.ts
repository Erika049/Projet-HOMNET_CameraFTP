import { VideoRepository } from "./video.repository";
import type { PrismaService } from "../../database/prisma.service";

const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const FROM = new Date("2026-12-06T07:00:00.000Z");
const TO = new Date("2026-12-06T18:00:00.000Z");

function createPrismaMock() {
  return {
    camera: { findFirst: jest.fn() },
    image: { findMany: jest.fn() },
    videoRequest: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    subscription: { findFirst: jest.fn() },
    video: {
      count: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(),
  };
}

function createRepository(prisma: ReturnType<typeof createPrismaMock>): VideoRepository {
  return new VideoRepository(prisma as unknown as PrismaService);
}

describe("VideoRepository", () => {
  it("charge le contexte de politique en filtrant par client", async () => {
    const prisma = createPrismaMock();
    prisma.camera.findFirst.mockResolvedValue({
      id: CAMERA_ID,
      clientId: CLIENT_ID,
      name: "Chantier Bonapriso – Grue",
      captureIntervalSeconds: 3,
    });
    prisma.image.findMany.mockResolvedValue([
      { id: "image-1", capturedAt: FROM },
      { id: "image-2", capturedAt: TO },
    ]);
    prisma.videoRequest.findFirst.mockResolvedValue(null);
    prisma.subscription.findFirst.mockResolvedValue({
      offer: {
        maxConcurrentGenerations: 2,
        maxVideos: 50,
        retentionDays: 37,
      },
    });
    prisma.videoRequest.count.mockResolvedValue(1);
    prisma.video.count.mockResolvedValue(4);

    const snapshot = await createRepository(prisma).loadPolicySnapshot(
      CLIENT_ID,
      CAMERA_ID,
      FROM,
      TO,
    );

    expect(snapshot.camera).toEqual({
      id: CAMERA_ID,
      clientId: CLIENT_ID,
      name: "Chantier Bonapriso – Grue",
      captureIntervalSeconds: 3,
    });
    expect(snapshot.images).toHaveLength(2);
    expect(snapshot.quota).toEqual({
      maxConcurrentGenerations: 2,
      activeGenerations: 1,
      maxVideos: 50,
      totalVideos: 4,
    });
    expect(snapshot.retentionDays).toBe(37);

    expect(prisma.camera.findFirst).toHaveBeenCalledWith({
      where: { id: CAMERA_ID, clientId: CLIENT_ID },
      select: { id: true, clientId: true, name: true, captureIntervalSeconds: true },
    });
    expect(prisma.image.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ clientId: CLIENT_ID, cameraId: CAMERA_ID }),
      }),
    );
    expect(prisma.videoRequest.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ clientId: CLIENT_ID, cameraId: CAMERA_ID }),
      }),
    );
  });

  it("mappe une demande existante vers le contrat de politique", async () => {
    const prisma = createPrismaMock();
    prisma.camera.findFirst.mockResolvedValue({
      id: CAMERA_ID,
      clientId: CLIENT_ID,
      name: "Chantier Bonapriso – Grue",
      captureIntervalSeconds: 3,
    });
    prisma.image.findMany.mockResolvedValue([]);
    prisma.videoRequest.findFirst.mockResolvedValue({
      id: "request-1",
      name: "Grue hier",
      periodStart: FROM,
      periodEnd: TO,
      cadence: 15,
      status: "terminee",
    });
    prisma.subscription.findFirst.mockResolvedValue(null);
    prisma.videoRequest.count.mockResolvedValue(0);
    prisma.video.count.mockResolvedValue(0);

    const snapshot = await createRepository(prisma).loadPolicySnapshot(
      CLIENT_ID,
      CAMERA_ID,
      FROM,
      TO,
    );

    expect(snapshot.existingVideo).toEqual({
      id: "request-1",
      name: "Grue hier",
      from: FROM,
      to: TO,
      cadence: 15,
      status: "terminee",
    });
    expect(snapshot.retentionDays).toBe(7);
    expect(snapshot.quota.maxConcurrentGenerations).toBeNull();
  });

  it("crée une demande avec un statut initial implicite", async () => {
    const prisma = createPrismaMock();
    prisma.videoRequest.create.mockResolvedValue({ id: "request-1" });

    const created = await createRepository(prisma).createRequest({
      clientId: CLIENT_ID,
      cameraId: CAMERA_ID,
      name: "Grue hier",
      from: FROM,
      to: TO,
      cadence: 15,
      imageCount: 120,
    });

    expect(created.id).toBe("request-1");
    expect(prisma.videoRequest.create).toHaveBeenCalledWith({
      data: {
        clientId: CLIENT_ID,
        cameraId: CAMERA_ID,
        name: "Grue hier",
        periodStart: FROM,
        periodEnd: TO,
        cadence: 15,
        imageCount: 120,
      },
      select: { id: true },
    });
  });

  it("marque une demande en échec lorsque le job ne peut pas être publié", async () => {
    const prisma = createPrismaMock();
    prisma.videoRequest.updateMany.mockResolvedValue({ count: 1 });

    await createRepository(prisma).markQueueFailed(
      "request-1",
      "VIDEO_QUEUE_UNAVAILABLE",
      "File indisponible.",
    );

    expect(prisma.videoRequest.updateMany).toHaveBeenCalledWith({
      where: { id: "request-1", status: "en_attente" },
      data: {
        status: "echec",
        progressPercent: 0,
        errorCode: "VIDEO_QUEUE_UNAVAILABLE",
        errorMessage: "File indisponible.",
        finishedAt: expect.any(Date),
      },
    });
  });

  it("pagine la bibliothèque du client connecté", async () => {
    const prisma = createPrismaMock();
    prisma.videoRequest.findMany.mockResolvedValue([{ id: "request-1" }]);
    prisma.videoRequest.count.mockResolvedValue(1);

    const result = await createRepository(prisma).listRequests({
      clientId: CLIENT_ID,
      page: 2,
      limit: 10,
      status: "terminee",
    });

    expect(result).toEqual({ items: [{ id: "request-1" }], total: 1 });
    expect(prisma.videoRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { clientId: CLIENT_ID, deletedAt: null, status: "terminee" },
        skip: 10,
        take: 10,
      }),
    );
    expect(prisma.videoRequest.count).toHaveBeenCalledWith({
      where: { clientId: CLIENT_ID, deletedAt: null, status: "terminee" },
    });
  });

  it("supprime logiquement une demande terminée sans toucher aux images", async () => {
    const requestId = "0e3f4a56-6c7d-4e8f-9a0b-1c2d3e4f5a6b";
    const prisma = createPrismaMock();
    prisma.$transaction.mockImplementation(
      async (callback: (transaction: ReturnType<typeof createPrismaMock>) => Promise<boolean>) =>
        callback(prisma),
    );
    prisma.videoRequest.findFirst.mockResolvedValue({ id: requestId });
    prisma.video.updateMany.mockResolvedValue({ count: 1 });
    prisma.videoRequest.update.mockResolvedValue({ id: requestId });

    const deleted = await createRepository(prisma).deleteRequest(CLIENT_ID, requestId);

    expect(deleted).toBe(true);
    expect(prisma.videoRequest.findFirst).toHaveBeenCalledWith({
      where: {
        id: requestId,
        clientId: CLIENT_ID,
        deletedAt: null,
        status: { notIn: ["en_attente", "en_cours"] },
      },
      select: { id: true },
    });
    expect(prisma.video.updateMany).toHaveBeenCalledWith({
      where: { requestId, clientId: CLIENT_ID, deletedAt: null },
      data: { deletedAt: expect.any(Date) },
    });
    expect(prisma.videoRequest.update).toHaveBeenCalledWith({
      where: { id: requestId },
      data: { deletedAt: expect.any(Date), status: "annulee" },
    });
  });

  it("refuse de supprimer une demande encore active", async () => {
    const prisma = createPrismaMock();
    prisma.$transaction.mockImplementation(
      async (callback: (transaction: ReturnType<typeof createPrismaMock>) => Promise<boolean>) =>
        callback(prisma),
    );
    prisma.videoRequest.findFirst.mockResolvedValue(null);

    const deleted = await createRepository(prisma).deleteRequest(CLIENT_ID, "request-active");

    expect(deleted).toBe(false);
    expect(prisma.video.updateMany).not.toHaveBeenCalled();
    expect(prisma.videoRequest.update).not.toHaveBeenCalled();
  });
});

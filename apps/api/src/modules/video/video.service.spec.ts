import { HttpException, HttpStatus } from "@nestjs/common";
import type { CreateVideoRequestInput, VideoPreviewQuery } from "@camera-ftp/shared";
import { VideoPolicyService } from "./video-policy.service";
import { VideoService } from "./video.service";
import type { VideoRepository, VideoPolicySnapshot } from "./video.repository";
import type { VideoJobQueue } from "./video.queue";

const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";

function recentPeriod(): { from: Date; to: Date } {
  return PERIOD;
}

const PERIOD = (() => {
  const to = new Date(Date.now() - 3_600_000);
  const from = new Date(to.getTime() - 3_600_000);
  return { from, to };
})();

function snapshot(overrides: Partial<VideoPolicySnapshot> = {}): VideoPolicySnapshot {
  const { from } = recentPeriod();
  return {
    camera: {
      id: CAMERA_ID,
      clientId: CLIENT_ID,
      name: "Chantier Bonapriso - Grue",
      captureIntervalSeconds: 3,
    },
    images: Array.from({ length: 10 }, (_, index) => ({
      id: `image-${index}`,
      capturedAt: new Date(from.getTime() + index * 3_000),
      available: true,
    })),
    existingVideo: null,
    quota: {
      maxConcurrentGenerations: 2,
      activeGenerations: 0,
      maxVideos: 50,
      totalVideos: 0,
    },
    retentionDays: 7,
    maxPeriodHours: 24,
    ...overrides,
  };
}

function previewInput(): VideoPreviewQuery {
  const { from, to } = recentPeriod();
  return {
    cameraId: CAMERA_ID,
    from: from.toISOString(),
    to: to.toISOString(),
    cadence: 15,
  };
}

function createInput(overrides: Partial<CreateVideoRequestInput> = {}): CreateVideoRequestInput {
  return { ...previewInput(), regenerate: false, name: "Grue", ...overrides };
}

function createRepositoryMock() {
  return {
    loadPolicySnapshot: jest.fn(),
    createRequest: jest.fn(),
    markQueueFailed: jest.fn(),
    listRequests: jest.fn(),
    findRequest: jest.fn(),
    deleteRequest: jest.fn(),
  };
}

function createService(
  repository: ReturnType<typeof createRepositoryMock>,
  queue?: VideoJobQueue,
): VideoService {
  return new VideoService(
    new VideoPolicyService(),
    repository as unknown as VideoRepository,
    queue,
  );
}

async function expectHttpError(
  action: () => Promise<unknown>,
  status: HttpStatus,
  code: string,
): Promise<void> {
  try {
    await action();
    throw new Error("Une erreur métier était attendue.");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(status);
    expect(exception.getResponse()).toMatchObject({ code });
  }
}

describe("VideoService", () => {
  it("calcule l'aperçu pour le client connecté", async () => {
    const repository = createRepositoryMock();
    repository.loadPolicySnapshot.mockResolvedValue(snapshot());
    const service = createService(repository);

    const preview = await service.preview(CLIENT_ID, previewInput());

    expect(preview.imageCount).toBe(10);
    expect(repository.loadPolicySnapshot).toHaveBeenCalledWith(
      CLIENT_ID,
      CAMERA_ID,
      expect.any(Date),
      expect.any(Date),
    );
  });

  it("refuse une caméra absente avant toute génération", async () => {
    const repository = createRepositoryMock();
    repository.loadPolicySnapshot.mockResolvedValue(snapshot({ camera: null }));
    const service = createService(repository);

    await expectHttpError(
      () => service.preview(CLIENT_ID, previewInput()),
      HttpStatus.NOT_FOUND,
      "CAMERA_NOT_FOUND",
    );
  });

  it("crée la demande et publie le job timelapse", async () => {
    const repository = createRepositoryMock();
    const queue = { enqueue: jest.fn().mockResolvedValue(undefined) };
    repository.loadPolicySnapshot.mockResolvedValue(snapshot());
    repository.createRequest.mockResolvedValue({ id: "request-1" });
    const service = createService(repository, queue);
    const input = createInput();

    const result = await service.create(CLIENT_ID, input);

    expect(result).toEqual({ id: "request-1", status: "PENDING" });
    expect(repository.createRequest).toHaveBeenCalledWith({
      clientId: CLIENT_ID,
      cameraId: CAMERA_ID,
      name: "Grue",
      from: new Date(input.from),
      to: new Date(input.to),
      cadence: 15,
      imageCount: 10,
    });
    expect(queue.enqueue).toHaveBeenCalledWith({
      requestId: "request-1",
      clientId: CLIENT_ID,
      cameraId: CAMERA_ID,
      from: input.from,
      to: input.to,
      fps: 15,
    });
  });

  it("n'enfile rien si la file est indisponible", async () => {
    const repository = createRepositoryMock();
    repository.loadPolicySnapshot.mockResolvedValue(snapshot());
    const service = createService(repository);

    await expectHttpError(
      () => service.create(CLIENT_ID, createInput()),
      HttpStatus.SERVICE_UNAVAILABLE,
      "VIDEO_QUEUE_UNAVAILABLE",
    );
    expect(repository.createRequest).not.toHaveBeenCalled();
  });

  it("marque la demande en échec si la publication du job échoue", async () => {
    const repository = createRepositoryMock();
    const queue = { enqueue: jest.fn().mockRejectedValue(new Error("Redis indisponible")) };
    repository.loadPolicySnapshot.mockResolvedValue(snapshot());
    repository.createRequest.mockResolvedValue({ id: "request-1" });
    repository.markQueueFailed.mockResolvedValue(undefined);
    const service = createService(repository, queue);

    await expectHttpError(
      () => service.create(CLIENT_ID, createInput()),
      HttpStatus.SERVICE_UNAVAILABLE,
      "VIDEO_QUEUE_UNAVAILABLE",
    );
    expect(repository.markQueueFailed).toHaveBeenCalledWith(
      "request-1",
      "VIDEO_QUEUE_UNAVAILABLE",
      "La demande n'a pas pu être transmise au service de génération.",
    );
  });

  it("bloque une régénération non confirmée", async () => {
    const { from, to } = recentPeriod();
    const repository = createRepositoryMock();
    const queue = { enqueue: jest.fn() };
    repository.loadPolicySnapshot.mockResolvedValue(
      snapshot({
        existingVideo: {
          id: "request-existing",
          name: "Grue",
          from,
          to,
          cadence: 15,
          status: "COMPLETED",
        },
      }),
    );
    const service = createService(repository, queue);

    await expectHttpError(
      () =>
        service.create(CLIENT_ID, createInput({ from: from.toISOString(), to: to.toISOString() })),
      HttpStatus.CONFLICT,
      "VIDEO_ALREADY_EXISTS",
    );
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it("borne la pagination de la bibliothèque", async () => {
    const repository = createRepositoryMock();
    repository.listRequests.mockResolvedValue({ items: [], total: 0 });
    const service = createService(repository);

    await service.list(CLIENT_ID, 0, 100, "COMPLETED");

    expect(repository.listRequests).toHaveBeenCalledWith({
      clientId: CLIENT_ID,
      page: 1,
      limit: 50,
      status: "COMPLETED",
    });
  });

  it("renvoie 404 pour une vidéo d'un autre client ou absente", async () => {
    const repository = createRepositoryMock();
    repository.findRequest.mockResolvedValue(null);
    repository.deleteRequest.mockResolvedValue(false);
    const service = createService(repository);

    await expectHttpError(
      () => service.get(CLIENT_ID, "request-other"),
      HttpStatus.NOT_FOUND,
      "VIDEO_NOT_FOUND",
    );
    await expectHttpError(
      () => service.remove(CLIENT_ID, "request-other"),
      HttpStatus.NOT_FOUND,
      "VIDEO_NOT_FOUND",
    );
  });
});

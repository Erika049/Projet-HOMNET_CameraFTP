import { MinioStorageService } from "../../storage/minio-storage.service";
import { VideoPresenter, type VideoRequestWithRelations } from "./video.presenter";

const CREATED_AT = new Date("2026-12-06T18:30:00.000Z");
const FROM = new Date("2026-12-06T07:00:00.000Z");
const TO = new Date("2026-12-06T18:00:00.000Z");

function record(overrides: Partial<VideoRequestWithRelations> = {}): VideoRequestWithRelations {
  return {
    id: "request-1",
    clientId: "client-1",
    cameraId: "camera-1",
    requestedById: null,
    name: "Grue – hier",
    periodStart: FROM,
    periodEnd: TO,
    fps: 15,
    status: "COMPLETED",
    progressPercent: 100,
    imageCount: 13_120,
    missingImageCount: 0,
    warning: null,
    errorCode: null,
    errorMessage: null,
    attempts: 1,
    objectKey: "clients/client-1/videos/request-1.mp4",
    durationSeconds: 875,
    sizeBytes: 190_000_000n,
    startedAt: CREATED_AT,
    completedAt: CREATED_AT,
    deletedAt: null,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    camera: { name: "Chantier Bonapriso – Grue" },
    ...overrides,
  };
}

function storageMock() {
  return {
    playbackUrl: jest.fn().mockResolvedValue("https://minio.local/play"),
    downloadLink: jest.fn().mockResolvedValue({
      url: "https://minio.local/download",
      fileName: "video-grue-hier.mp4",
      expiresAt: CREATED_AT.toISOString(),
    }),
  };
}

function createPresenter(storage: ReturnType<typeof storageMock>): VideoPresenter {
  return new VideoPresenter(storage as unknown as MinioStorageService);
}

describe("VideoPresenter", () => {
  it("présente une vidéo terminée avec son URL signée", async () => {
    const storage = storageMock();
    const presenter = createPresenter(storage);

    const item = await presenter.present(record());

    expect(item).toMatchObject({
      id: "request-1",
      name: "Grue – hier",
      cameraId: "camera-1",
      cameraName: "Chantier Bonapriso – Grue",
      from: FROM.toISOString(),
      to: TO.toISOString(),
      cadence: 15,
      status: "COMPLETED",
      imageCount: 13_120,
      durationSeconds: 875,
      sizeBytes: 190_000_000,
      videoUrl: "https://minio.local/play",
      warning: null,
    });
    expect(storage.playbackUrl).toHaveBeenCalledWith("clients/client-1/videos/request-1.mp4");
  });

  it("explique pourquoi une vidéo est partielle ou en échec", async () => {
    const presenter = createPresenter(storageMock());

    const partial = await presenter.present(
      record({ status: "COMPLETED_WITH_WARNINGS", missingImageCount: 12 }),
    );
    const failed = await presenter.present(
      record({ status: "FAILED", errorMessage: "Aucune image n'est disponible." }),
    );

    expect(partial.warning).toBe("12 images manquantes sur la période.");
    expect(failed.warning).toBe("Aucune image n'est disponible.");
  });

  it("ne signe pas de fichier absent ou supprimé", async () => {
    const storage = storageMock();
    const presenter = createPresenter(storage);

    const item = await presenter.present(
      record({ objectKey: null, status: "PROCESSING", progressPercent: 40 }),
    );

    expect(item.videoUrl).toBeNull();
    expect(item.sizeBytes).toBeNull();
    expect(item.warning).toBeNull();
    expect(storage.playbackUrl).not.toHaveBeenCalled();
    await expect(presenter.downloadLink(record({ objectKey: null }))).resolves.toBeNull();
  });
});

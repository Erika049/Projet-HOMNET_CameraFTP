import { HttpException, HttpStatus } from "@nestjs/common";
import type { VideoItem } from "@camera-ftp/shared";
import { VideoController } from "./video.controller";
import type { VideoPresenter } from "./video.presenter";
import type { VideoService } from "./video.service";
import type { AuditService } from "../audit/audit.service";
import type { AuthUser } from "../identity/auth.decorators";
import type { RequestMeta } from "../../common/request-meta";

const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const REQUEST_ID = "0e3f4a56-6c7d-4e8f-9a0b-1c2d3e4f5a6b";
const FROM = "2026-12-06T07:00:00.000Z";
const TO = "2026-12-06T18:00:00.000Z";
const USER = { id: "user-1", role: "CLIENT", displayName: "Client" } as unknown as AuthUser;
const META = { ip: "127.0.0.1", userAgent: "jest", requestId: null } as RequestMeta;
const audit = { recordSafely: jest.fn() };

function videoItem(overrides: Partial<VideoItem> = {}): VideoItem {
  return {
    id: REQUEST_ID,
    name: "Grue – hier",
    cameraId: CAMERA_ID,
    cameraName: "Chantier Bonapriso – Grue",
    from: FROM,
    to: TO,
    cadence: 15,
    status: "PENDING",
    createdAt: "2026-12-06T18:30:00.000Z",
    imageCount: 120,
    durationSeconds: 8,
    progressPercent: 0,
    sizeBytes: null,
    videoUrl: null,
    warning: null,
    ...overrides,
  };
}

function createServiceMock() {
  return {
    preview: jest.fn(),
    create: jest.fn(),
    list: jest.fn(),
    get: jest.fn(),
    remove: jest.fn(),
  };
}

function createPresenterMock() {
  return {
    present: jest.fn(),
    downloadLink: jest.fn(),
  };
}

function createController(
  service: ReturnType<typeof createServiceMock>,
  presenter: ReturnType<typeof createPresenterMock>,
): VideoController {
  return new VideoController(
    service as unknown as VideoService,
    presenter as unknown as VideoPresenter,
    audit as unknown as AuditService,
  );
}

async function expectHttpError(
  action: () => Promise<unknown>,
  status: HttpStatus,
  code: string,
): Promise<void> {
  try {
    await action();
    throw new Error("Une erreur HTTP était attendue.");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(status);
    expect(exception.getResponse()).toMatchObject({ code });
  }
}

describe("VideoController", () => {
  it("calcule l'aperçu avec la caméra et la cadence demandées", async () => {
    const service = createServiceMock();
    const presenter = createPresenterMock();
    const preview = {
      imageCount: 120,
      estimatedDurationSeconds: 8,
      missingRanges: [],
      existingVideo: null,
    };
    service.preview.mockResolvedValue(preview);
    const controller = createController(service, presenter);

    const result = await controller.preview(CLIENT_ID, {
      cameraId: CAMERA_ID,
      from: FROM,
      to: TO,
      cadence: "15",
    });

    expect(result).toEqual(preview);
    expect(service.preview).toHaveBeenCalledWith(CLIENT_ID, {
      cameraId: CAMERA_ID,
      from: FROM,
      to: TO,
      cadence: 15,
    });
  });

  it("crée une demande puis renvoie la vidéo présentée", async () => {
    const service = createServiceMock();
    const presenter = createPresenterMock();
    const item = videoItem({ imageCount: 120 });
    service.create.mockResolvedValue({ id: REQUEST_ID, status: "PENDING" });
    service.get.mockResolvedValue({ id: REQUEST_ID });
    presenter.present.mockResolvedValue(item);
    const controller = createController(service, presenter);

    const result = await controller.create(
      CLIENT_ID,
      {
        cameraId: CAMERA_ID,
        from: FROM,
        to: TO,
        cadence: 15,
        name: "Grue – hier",
        regenerate: false,
      },
      USER,
      META,
    );

    expect(result).toEqual(item);
    expect(service.create).toHaveBeenCalledWith(CLIENT_ID, {
      cameraId: CAMERA_ID,
      from: FROM,
      to: TO,
      cadence: 15,
      name: "Grue – hier",
      regenerate: false,
    });
    expect(service.get).toHaveBeenCalledWith(CLIENT_ID, REQUEST_ID);
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "video.requested",
        clientId: CLIENT_ID,
        target: expect.objectContaining({ id: REQUEST_ID }),
      }),
    );
  });

  it("pagine et présente la bibliothèque", async () => {
    const service = createServiceMock();
    const presenter = createPresenterMock();
    const item = videoItem({ status: "COMPLETED" });
    service.list.mockResolvedValue({ items: [{ id: REQUEST_ID }], total: 1 });
    presenter.present.mockResolvedValue(item);
    const controller = createController(service, presenter);

    const result = await controller.list(CLIENT_ID, {
      page: "2",
      limit: "10",
      status: "COMPLETED",
    });

    expect(result).toEqual([item]);
    expect(service.list).toHaveBeenCalledWith(CLIENT_ID, 2, 10, "COMPLETED");
  });

  it("prépare le téléchargement d'une vidéo disponible", async () => {
    const service = createServiceMock();
    const presenter = createPresenterMock();
    const link = {
      url: "https://minio.local/video.mp4",
      fileName: "video-grue-hier.mp4",
      expiresAt: "2026-12-07T13:00:00.000Z",
    };
    service.get.mockResolvedValue({ id: REQUEST_ID });
    presenter.downloadLink.mockResolvedValue(link);
    const controller = createController(service, presenter);

    await expect(controller.download(CLIENT_ID, REQUEST_ID, USER, META)).resolves.toEqual(link);
  });

  it("retourne 404 quand le fichier vidéo n'existe pas encore", async () => {
    const service = createServiceMock();
    const presenter = createPresenterMock();
    service.get.mockResolvedValue({ id: REQUEST_ID });
    presenter.downloadLink.mockResolvedValue(null);
    const controller = createController(service, presenter);

    await expectHttpError(
      () => controller.download(CLIENT_ID, REQUEST_ID, USER, META),
      HttpStatus.NOT_FOUND,
      "VIDEO_NOT_READY",
    );
  });

  it("supprime une vidéo de la bibliothèque", async () => {
    const service = createServiceMock();
    service.remove.mockResolvedValue(undefined);
    const controller = createController(service, createPresenterMock());

    await expect(controller.remove(CLIENT_ID, REQUEST_ID, USER, META)).resolves.toBeUndefined();
    expect(service.remove).toHaveBeenCalledWith(CLIENT_ID, REQUEST_ID);
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({ action: "video.deleted", clientId: CLIENT_ID }),
    );
  });

  it("refuse une cadence inconnue", () => {
    const controller = createController(createServiceMock(), createPresenterMock());

    try {
      controller.preview(CLIENT_ID, {
        cameraId: CAMERA_ID,
        from: FROM,
        to: TO,
        cadence: "7",
      });
      throw new Error("Une erreur HTTP était attendue.");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const exception = error as HttpException;
      expect(exception.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(exception.getResponse()).toMatchObject({ code: "INVALID_VIDEO_REQUEST" });
    }
  });

  it("refuse un statut ou un identifiant invalide", async () => {
    const service = createServiceMock();
    const controller = createController(service, createPresenterMock());

    await expectHttpError(
      () => controller.list(CLIENT_ID, { status: "inconnu" }),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "INVALID_VIDEO_STATUS",
    );
    await expectHttpError(
      () => controller.get(CLIENT_ID, "pas-un-uuid"),
      HttpStatus.BAD_REQUEST,
      "INVALID_VIDEO_ID",
    );
  });
});

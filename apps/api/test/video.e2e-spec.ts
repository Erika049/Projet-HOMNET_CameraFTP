import type { ExecutionContext, INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type { VideoItem, VideoPreview } from "@camera-ftp/shared";
import request from "supertest";
import { ClientAuthGuard } from "../src/auth/client-auth.guard";
import { VideoController } from "../src/modules/video/video.controller";
import { VideoPresenter } from "../src/modules/video/video.presenter";
import { VideoService } from "../src/modules/video/video.service";
import { AuditService } from "../src/modules/audit/audit.service";

const CLIENT_ID = "3d0f0a34-4a8a-4e9d-b9c4-9e6d8f2c4b11";
const CAMERA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const VIDEO_ID = "0e3f4a56-6c7d-4e8f-9a0b-1c2d3e4f5a6b";
const PERIOD = {
  from: "2026-12-06T07:00:00.000Z",
  to: "2026-12-06T08:00:00.000Z",
};

const VIDEO: VideoItem = {
  id: VIDEO_ID,
  name: "Grue",
  cameraId: CAMERA_ID,
  cameraName: "Chantier Bonapriso – Grue",
  ...PERIOD,
  cadence: 15,
  status: "PENDING",
  createdAt: "2026-12-06T08:05:00.000Z",
  imageCount: 120,
  durationSeconds: 8,
  progressPercent: 0,
  sizeBytes: null,
  videoUrl: null,
  warning: null,
};

const PREVIEW: VideoPreview = {
  imageCount: 120,
  estimatedDurationSeconds: 8,
  missingRanges: [],
  existingVideo: null,
};

describe("Video (e2e)", () => {
  let app: INestApplication | undefined;
  const service = {
    preview: jest.fn(),
    create: jest.fn(),
    get: jest.fn(),
    list: jest.fn(),
    remove: jest.fn(),
  };
  const audit = { recordSafely: jest.fn() };
  const presenter = {
    present: jest.fn(),
    downloadLink: jest.fn(),
  };

  beforeAll(async () => {
    const guard = {
      canActivate: (context: ExecutionContext): boolean => {
        const request = context.switchToHttp().getRequest();
        request.user = { clientId: CLIENT_ID, role: "client" };
        return true;
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [VideoController],
      providers: [
        { provide: VideoService, useValue: service },
        { provide: VideoPresenter, useValue: presenter },
        { provide: AuditService, useValue: audit },
      ],
    })
      .overrideGuard(ClientAuthGuard)
      .useValue(guard)
      .compile();

    service.preview.mockResolvedValue(PREVIEW);
    service.create.mockResolvedValue({ id: VIDEO_ID, status: "PENDING" });
    service.get.mockResolvedValue({ id: VIDEO_ID });
    service.list.mockResolvedValue({ items: [], total: 0 });
    service.remove.mockResolvedValue(undefined);
    presenter.present.mockResolvedValue(VIDEO);
    presenter.downloadLink.mockResolvedValue(null);

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it("POST /api/v1/portal/videos", async () => {
    await request(app!.getHttpServer())
      .post("/api/v1/portal/videos")
      .send({ cameraId: CAMERA_ID, ...PERIOD, cadence: 15, name: "Grue", regenerate: false })
      .expect(201)
      .expect(VIDEO);

    expect(service.create).toHaveBeenCalledWith(
      CLIENT_ID,
      expect.objectContaining({ cameraId: CAMERA_ID, cadence: 15, name: "Grue" }),
    );
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({ action: "video.requested", clientId: CLIENT_ID }),
    );
  });

  it("GET /api/v1/portal/videos/preview", async () => {
    await request(app!.getHttpServer())
      .get("/api/v1/portal/videos/preview")
      .query({ cameraId: CAMERA_ID, ...PERIOD, cadence: 15 })
      .expect(200)
      .expect(PREVIEW);

    expect(service.preview).toHaveBeenCalledWith(
      CLIENT_ID,
      expect.objectContaining({ cameraId: CAMERA_ID, cadence: 15 }),
    );
  });

  it("GET /api/v1/portal/videos", async () => {
    await request(app!.getHttpServer()).get("/api/v1/portal/videos").expect(200).expect([]);

    expect(service.list).toHaveBeenCalledWith(CLIENT_ID, 1, 50, undefined);
  });

  it("rejette un statut de filtre inconnu", async () => {
    const response = await request(app!.getHttpServer())
      .get("/api/v1/portal/videos")
      .query({ status: "brouillon" })
      .expect(422);

    expect(response.body).toMatchObject({ code: "INVALID_VIDEO_STATUS" });
  });

  it("rejette un identifiant invalide", async () => {
    const response = await request(app!.getHttpServer())
      .delete("/api/v1/portal/videos/video-1")
      .expect(400);

    expect(response.body).toMatchObject({ code: "INVALID_VIDEO_ID" });
  });

  it("DELETE /api/v1/portal/videos/:id", async () => {
    await request(app!.getHttpServer()).delete(`/api/v1/portal/videos/${VIDEO_ID}`).expect(204);

    expect(service.remove).toHaveBeenCalledWith(CLIENT_ID, VIDEO_ID);
    expect(audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({ action: "video.deleted", clientId: CLIENT_ID }),
    );
  });

  it("refuse le téléchargement d'une vidéo non disponible", async () => {
    const response = await request(app!.getHttpServer())
      .post(`/api/v1/portal/videos/${VIDEO_ID}/download`)
      .expect(404);

    expect(response.body).toMatchObject({ code: "VIDEO_NOT_READY" });
  });
});

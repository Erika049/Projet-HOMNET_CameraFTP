import "../src/load-env";
import type { ExecutionContext, INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { ClientAuthGuard } from "../src/auth/client-auth.guard";
import { PrismaService } from "../src/database/prisma.service";
import { VideoController } from "../src/modules/video/video.controller";
import { VideoPolicyService } from "../src/modules/video/video-policy.service";
import { VideoPresenter } from "../src/modules/video/video.presenter";
import { VideoRepository } from "../src/modules/video/video.repository";
import { VideoService } from "../src/modules/video/video.service";
import { VIDEO_JOB_QUEUE } from "../src/modules/video/video.queue";
import { MinioStorageService } from "../src/storage/minio-storage.service";

const CLIENT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const CLIENT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OFFER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CAMERA_A = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const CAMERA_B = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const REQUEST_A = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const REQUEST_B = "99999999-9999-4999-8999-999999999999";
const VIDEO_A = "11111111-2222-4333-8444-555555555555";
const VIDEO_B = "66666666-7777-4888-8999-000000000000";
const FROM = new Date("2026-12-07T08:00:00.000Z");
const TO = new Date("2026-12-07T09:00:00.000Z");

describe("Video intégration base réelle (e2e)", () => {
  let app: INestApplication | undefined;
  let prisma: PrismaClient;

  const storage = {
    playbackUrl: jest.fn(async (storageKey: string) => `https://minio.test/play/${storageKey}`),
    downloadLink: jest.fn(async (storageKey: string, fileName: string) => ({
      url: `https://minio.test/download/${storageKey}`,
      fileName,
      expiresAt: "2026-12-08T13:00:00.000Z",
    })),
  };

  beforeAll(async () => {
    prisma = new PrismaClient();
    await cleanup(prisma);

    await prisma.offer.create({
      data: {
        id: OFFER_ID,
        code: "E2E-DB",
        name: "Offre intégration",
        maxConcurrentGenerations: 2,
        maxVideos: 100,
        retentionDays: 30,
      },
    });
    await prisma.client.createMany({
      data: [
        {
          id: CLIENT_A,
          companyName: "Client A",
          code: "CLI-9001",
          login: "client-a",
          email: "a@example.cm",
          phone: "+237600000001",
          storagePrefix: "clients/a/",
        },
        {
          id: CLIENT_B,
          companyName: "Client B",
          code: "CLI-9002",
          login: "client-b",
          email: "b@example.cm",
          phone: "+237600000002",
          storagePrefix: "clients/b/",
        },
      ],
    });
    await prisma.subscription.createMany({
      data: [
        { clientId: CLIENT_A, offerId: OFFER_ID, status: "actif", startedAt: FROM },
        { clientId: CLIENT_B, offerId: OFFER_ID, status: "actif", startedAt: FROM },
      ],
    });
    await prisma.camera.createMany({
      data: [
        {
          id: CAMERA_A,
          clientId: CLIENT_A,
          name: "Caméra A",
          serialNumber: "E2E-DB-A",
          status: "active",
          captureIntervalSeconds: 3,
        },
        {
          id: CAMERA_B,
          clientId: CLIENT_B,
          name: "Caméra B",
          serialNumber: "E2E-DB-B",
          status: "active",
          captureIntervalSeconds: 3,
        },
      ],
    });
    await prisma.videoRequest.createMany({
      data: [
        {
          id: REQUEST_A,
          clientId: CLIENT_A,
          cameraId: CAMERA_A,
          name: "Vidéo A",
          periodStart: FROM,
          periodEnd: TO,
          cadence: 15,
          status: "terminee",
          progressPercent: 100,
          imageCount: 900,
          finishedAt: TO,
        },
        {
          id: REQUEST_B,
          clientId: CLIENT_B,
          cameraId: CAMERA_B,
          name: "Vidéo B",
          periodStart: FROM,
          periodEnd: TO,
          cadence: 15,
          status: "terminee",
          progressPercent: 100,
          imageCount: 900,
          finishedAt: TO,
        },
      ],
    });
    await prisma.video.createMany({
      data: [
        {
          id: VIDEO_A,
          requestId: REQUEST_A,
          clientId: CLIENT_A,
          cameraId: CAMERA_A,
          storageKey: "clients/a/videos/a.mp4",
          durationSeconds: 60,
          sizeBytes: 1_000,
        },
        {
          id: VIDEO_B,
          requestId: REQUEST_B,
          clientId: CLIENT_B,
          cameraId: CAMERA_B,
          storageKey: "clients/b/videos/b.mp4",
          durationSeconds: 60,
          sizeBytes: 2_000,
        },
      ],
    });

    const guard = {
      canActivate: (context: ExecutionContext): boolean => {
        context.switchToHttp().getRequest().user = { clientId: CLIENT_A, role: "CLIENT" };
        return true;
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [VideoController],
      providers: [
        PrismaService,
        VideoPolicyService,
        VideoRepository,
        VideoService,
        VideoPresenter,
        { provide: MinioStorageService, useValue: storage },
        { provide: VIDEO_JOB_QUEUE, useValue: { enqueue: jest.fn() } },
      ],
    })
      .overrideGuard(ClientAuthGuard)
      .useValue(guard)
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await cleanup(prisma);
    await prisma.$disconnect();
  });

  it("liste uniquement les vidéos du client authentifié", async () => {
    const response = await request(app!.getHttpServer()).get("/api/v1/portal/videos").expect(200);

    expect(response.body).toHaveLength(1);
    expect(response.body[0]).toMatchObject({
      id: REQUEST_A,
      cameraId: CAMERA_A,
      videoUrl: "https://minio.test/play/clients/a/videos/a.mp4",
    });
  });

  it("retourne 404 pour la vidéo d'un autre client", async () => {
    await request(app!.getHttpServer())
      .get(`/api/v1/portal/videos/${REQUEST_B}`)
      .expect(404)
      .expect(({ body }) => {
        expect(body).toMatchObject({ code: "VIDEO_NOT_FOUND" });
      });
  });

  it("refuse la suppression d'une vidéo d'un autre client sans la modifier", async () => {
    await request(app!.getHttpServer()).delete(`/api/v1/portal/videos/${REQUEST_B}`).expect(404);

    const requestB = await prisma.videoRequest.findUnique({ where: { id: REQUEST_B } });
    expect(requestB?.deletedAt).toBeNull();
    expect(requestB?.status).toBe("terminee");
  });

  it("refuse une création sur la caméra d'un autre client", async () => {
    await request(app!.getHttpServer())
      .post("/api/v1/portal/videos")
      .send({ cameraId: CAMERA_B, from: FROM.toISOString(), to: TO.toISOString(), cadence: 15 })
      .expect(404)
      .expect(({ body }) => {
        expect(body).toMatchObject({ code: "CAMERA_NOT_FOUND" });
      });
  });

  it("renvoie le lien signé du client authentifié et refuse celui de l'autre client", async () => {
    await request(app!.getHttpServer())
      .post(`/api/v1/portal/videos/${REQUEST_A}/download`)
      .expect(201)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          url: "https://minio.test/download/clients/a/videos/a.mp4",
          fileName: "video-video-a.mp4",
        });
      });

    await request(app!.getHttpServer())
      .post(`/api/v1/portal/videos/${REQUEST_B}/download`)
      .expect(404);
  });
});

async function cleanup(prisma: PrismaClient): Promise<void> {
  const clientIds = [CLIENT_A, CLIENT_B];
  await prisma.video.deleteMany({ where: { clientId: { in: clientIds } } });
  await prisma.videoRequest.deleteMany({ where: { clientId: { in: clientIds } } });
  await prisma.image.deleteMany({ where: { clientId: { in: clientIds } } });
  await prisma.camera.deleteMany({ where: { clientId: { in: clientIds } } });
  await prisma.subscription.deleteMany({ where: { clientId: { in: clientIds } } });
  await prisma.client.deleteMany({ where: { id: { in: clientIds } } });
  await prisma.offer.deleteMany({ where: { id: OFFER_ID } });
}

import { TIMELAPSE_QUEUE } from "@camera-ftp/shared";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import type TestAgent from "supertest/lib/agent";
import { VideoNotifierService } from "../src/modules/video/video-notifier.service";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const HOUR = 3_600_000;

/**
 * Génération de timelapse de bout en bout côté API (cahier des charges §9.2 à §9.6) : vraie
 * base, vraie session client, vrai filtre d'erreurs (codes et messages reçus par le portail).
 */
describe("Vidéos timelapse : demande et fin de génération (e2e)", () => {
  let ctx: TestContext;
  let client: TestAgent;
  let clientId: string;
  let cameraId: string;
  const createdIds: string[] = [];
  // Période passée de 2 h, avec une image toutes les 10 minutes sur la première heure.
  const periodEnd = new Date(Math.floor((Date.now() - 2 * HOUR) / 60_000) * 60_000);
  const periodStart = new Date(periodEnd.getTime() - 2 * HOUR);

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = `video-${uid()}`;
    const record = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Vidéo E2E",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientId = record.id;
    // Offre propre au test : période vidéo limitée à 3 h.
    const plan = await ctx.prisma.plan.create({
      data: {
        code: `E2E-VID-${uid().toUpperCase()}`,
        name: "Offre vidéo E2E",
        minCaptureIntervalSec: 3,
        retentionDays: 7,
        extendedRetentionDays: 0,
        maxConcurrentVideoJobs: 2,
        maxStoredVideos: 10,
        maxVideoPeriodHours: 3,
        supportChannels: ["EMAIL"],
      },
    });
    await ctx.prisma.subscription.create({
      data: {
        clientId,
        planId: plan.id,
        status: "ACTIVE",
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() + 365 * 86_400_000),
      },
    });
    const camera = await ctx.prisma.camera.create({
      data: {
        clientId,
        name: "Quai Bonabéri",
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
        captureIntervalSeconds: 600,
      },
    });
    cameraId = camera.id;
    const folder = await ctx.prisma.dayFolder.create({
      data: {
        clientId,
        cameraId,
        day: new Date(Date.UTC(2026, 0, 1)),
        currentUntil: new Date(Date.now() + 7 * 86_400_000),
        retentionEndsAt: new Date(Date.now() + 97 * 86_400_000),
      },
    });
    for (let i = 0; i < 6; i += 1) {
      const at = new Date(periodStart.getTime() + i * 600_000);
      await ctx.prisma.image.create({
        data: {
          clientId,
          cameraId,
          folderId: folder.id,
          objectKey: `clients/${login}/${cameraId}/${uid()}.jpg`,
          originalFilename: `capture-${i}.jpg`,
          capturedAt: at,
          receivedAt: at,
          format: "JPEG",
          width: 1280,
          height: 720,
          sizeBytes: 200_000,
          sha256: uid().padEnd(64, "0"),
          status: "AVAILABLE",
        },
      });
    }
    const user = await createUser(ctx.prisma, "CLIENT", { clientId });
    client = await signIn(ctx, user.login, user.password, user.phone);
  });

  afterAll(async () => {
    // Les demandes créées ne doivent pas rester dans la file d'un worker de développement.
    const connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
      maxRetriesPerRequest: null,
    });
    const queue = new Queue(TIMELAPSE_QUEUE, { connection });
    for (const id of createdIds) await queue.remove(id).catch(() => undefined);
    await queue.close();
    await connection.quit();
    await ctx.close();
  });

  const body = (from: Date, to: Date, extra: Record<string, unknown> = {}) => ({
    cameraId,
    from: from.toISOString(),
    to: to.toISOString(),
    cadence: 15,
    ...extra,
  });

  it("l'offre du portail indique la période vidéo maximale", async () => {
    const res = await client.get("/api/v1/portal/offer").expect(200);
    expect(res.body.maxVideoPeriodHours).toBe(3);
  });

  it("aperçu : images de la période et plage manquante signalée", async () => {
    const res = await client
      .get("/api/v1/portal/videos/preview")
      .query({ cameraId, from: periodStart.toISOString(), to: periodEnd.toISOString() })
      .expect(200);
    expect(res.body).toMatchObject({ imageCount: 6, existingVideo: null });
  });

  it("période sans image : refus avec un message explicite", async () => {
    const res = await client
      .post("/api/v1/portal/videos")
      .send(body(new Date(periodEnd.getTime() - 30 * 60_000), periodEnd))
      .expect(422);
    expect(res.body).toMatchObject({
      code: "NO_IMAGES",
      message:
        "Aucune image n'est disponible sur cette période. Choisissez une autre plage horaire.",
    });
  });

  it("période plus longue que l'offre : refus avec la limite de l'offre", async () => {
    const res = await client
      .post("/api/v1/portal/videos")
      .send(body(new Date(periodEnd.getTime() - 4 * HOUR), periodEnd))
      .expect(422);
    expect(res.body).toMatchObject({
      code: "PERIOD_TOO_LONG",
      message: "La période demandée dépasse la durée maximale de votre offre (3 h).",
    });
  });

  it("fin avant début : premier motif de validation transmis tel quel", async () => {
    const res = await client.post("/api/v1/portal/videos").send(body(periodEnd, periodStart));
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: "INVALID_VIDEO_REQUEST",
      message: "L'heure de fin doit être postérieure à l'heure de début.",
    });
  });

  it("demande valide : enregistrée « en attente », puis doublon signalé", async () => {
    const res = await client
      .post("/api/v1/portal/videos")
      .send(body(periodStart, periodEnd, { name: "Quai – matin" }))
      .expect(201);
    createdIds.push(res.body.id);
    expect(res.body).toMatchObject({ status: "PENDING", imageCount: 6, name: "Quai – matin" });

    const again = await client.post("/api/v1/portal/videos").send(body(periodStart, periodEnd));
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({
      code: "VIDEO_ALREADY_EXISTS",
      details: { videoId: res.body.id },
    });
  });

  it("fin de génération : le client est prévenu dans sa cloche (prête puis échec)", async () => {
    const [id] = createdIds;
    await ctx.prisma.timelapseVideo.update({
      where: { id },
      data: { status: "COMPLETED_WITH_WARNINGS", missingImageCount: 6, objectKey: "x.mp4" },
    });
    await ctx.app.get(VideoNotifierService).handle({ kind: "READY", requestId: id! });

    const bell = await client.get("/api/v1/notifications").expect(200);
    const ready = bell.body.items.find((n: { event: string }) => n.event === "video.ready");
    expect(ready.subject).toBe("Votre timelapse est prêt : Quai – matin");
    expect(ready.body).toContain("Quai Bonabéri");
    expect(ready.body).toContain("Attention : 6 images manquantes sur la période.");

    const failed = await ctx.prisma.timelapseVideo.create({
      data: {
        clientId,
        cameraId,
        name: "Quai – échec",
        periodStart,
        periodEnd: new Date(periodStart.getTime() + HOUR),
        fps: 15,
        status: "FAILED",
        errorCode: "VIDEO_ENGINE_UNAVAILABLE",
        errorMessage:
          "Le service de montage vidéo est momentanément indisponible. L'équipe HOMNET est prévenue ; vous pourrez relancer la demande.",
      },
    });
    await ctx.app.get(VideoNotifierService).handle({ kind: "FAILED", requestId: failed.id });
    const rows = await ctx.prisma.notification.findMany({
      where: { clientId, event: "video.failed" },
    });
    expect(rows.map((r) => r.channel).sort()).toEqual(["CONSOLE", "EMAIL", "PORTAL"]);
    expect(rows[0]?.body).toBe(
      "Le timelapse « Quai – échec » n'a pas pu être généré : Le service de montage vidéo est momentanément indisponible. L'équipe HOMNET est prévenue. Vous pouvez relancer la demande.",
    );
  });
});

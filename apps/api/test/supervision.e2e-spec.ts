import type TestAgent from "supertest/lib/agent";
import { CameraActivityService } from "../src/modules/cameras/camera-activity.service";
import { CamerasRepository } from "../src/modules/cameras/cameras.repository";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const URL = "/api/v1/admin/supervision/interruptions";

/** Historique des interruptions des caméras (CAM-08, cahier des charges §11.4). */
describe("Supervision : historique des interruptions (e2e)", () => {
  let ctx: TestContext;
  let clientId: string;
  let admin: TestAgent;
  let support: TestAgent;
  let clientUser: TestAgent;
  const minutesAgo = (now: Date, m: number) => new Date(now.getTime() - m * 60_000);

  beforeAll(async () => {
    ctx = await createTestApp();
    const login = `supervision-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Supervision E2E",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientId = client.id;
    const a = await createUser(ctx.prisma, "ADMIN");
    admin = await signIn(ctx, a.login, a.password, a.phone);
    const s = await createUser(ctx.prisma, "SUPPORT");
    support = await signIn(ctx, s.login, s.password, s.phone);
    const c = await createUser(ctx.prisma, "CLIENT", { clientId });
    clientUser = await signIn(ctx, c.login, c.password, c.phone);
  });

  afterAll(async () => ctx.close());

  async function camera(name: string, status: "ACTIVE" | "OFFLINE", last: Date | null) {
    return ctx.prisma.camera.create({
      data: {
        clientId,
        name,
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status,
        captureIntervalSeconds: 60,
        lastImageAt: last,
      },
    });
  }

  const sweep = (now: Date) => ctx.app.get(CameraActivityService).sweep(now);

  it("inscrit le début et la fin d'une interruption détectée, avec sa durée", async () => {
    const now = new Date();
    const lastImage = minutesAgo(now, 120);
    const cam = await camera("Quai interrompu", "ACTIVE", lastImage);

    await sweep(now);
    let res = await admin.get(URL).query({ cameraId: cam.id }).expect(200);
    expect(res.body).toMatchObject({ total: 1, page: 1, limit: 10 });
    expect(res.body.items[0]).toMatchObject({
      cameraId: cam.id,
      cameraName: "Quai interrompu",
      clientName: "Supervision E2E",
      startedAt: lastImage.toISOString(),
      endedAt: null,
      ongoing: true,
      endReason: null,
      captureIntervalSeconds: 60,
      // En cours depuis 2 h, 1 image par minute : 120 captures échues sans image.
      estimatedMissedImages: 120,
    });

    // Reprise : une image arrive, la détection remet la caméra en ligne.
    const resumed = minutesAgo(now, -1);
    await ctx.prisma.camera.update({ where: { id: cam.id }, data: { lastImageAt: resumed } });
    await sweep(resumed);

    res = await admin.get(URL).query({ cameraId: cam.id }).expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0]).toMatchObject({
      startedAt: lastImage.toISOString(),
      endedAt: resumed.toISOString(),
      ongoing: false,
      endReason: "Reprise des images",
      // 121 min entre la dernière image et l'image de reprise : 120 images manquées.
      estimatedMissedImages: 120,
    });

    const history = await ctx.prisma.cameraStatusHistory.findMany({
      where: { cameraId: cam.id },
      orderBy: { changedAt: "asc" },
      select: { fromStatus: true, toStatus: true, reason: true },
    });
    expect(history).toEqual([
      {
        fromStatus: "ACTIVE",
        toStatus: "OFFLINE",
        reason: "Aucune image reçue dans le délai attendu",
      },
      { fromStatus: "OFFLINE", toStatus: "ACTIVE", reason: "Images de nouveau reçues" },
    ]);
  });

  it("termine l'interruption quand l'administrateur suspend la caméra", async () => {
    const now = new Date();
    const cam = await camera("Grue suspendue", "ACTIVE", minutesAgo(now, 90));
    await sweep(now);
    await ctx.app.get(CamerasRepository).updateStatus(cam.id, "SUSPENDED");

    const res = await admin.get(URL).query({ cameraId: cam.id }).expect(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ ongoing: false, endReason: "Caméra suspendue" });
    expect(res.body.items[0].endedAt).not.toBeNull();
  });

  it("montre une caméra déjà hors ligne sans historique, depuis sa dernière image", async () => {
    const now = new Date();
    const lastImage = minutesAgo(now, 300);
    const cam = await camera("Parking ancien", "OFFLINE", lastImage);

    const res = await support.get(URL).query({ cameraId: cam.id }).expect(200);
    expect(res.body.items).toEqual([
      {
        id: `camera:${cam.id}`,
        cameraId: cam.id,
        cameraName: "Parking ancien",
        clientName: "Supervision E2E",
        startedAt: lastImage.toISOString(),
        endedAt: null,
        ongoing: true,
        endReason: null,
        captureIntervalSeconds: 60,
        estimatedMissedImages: 300,
      },
    ]);
  });

  it("filtre par période : une interruption terminée il y a 10 jours n'apparaît qu'à 30 jours", async () => {
    const now = new Date();
    const cam = await camera("Entrepôt ancien", "ACTIVE", minutesAgo(now, 1));
    const days = (d: number) => minutesAgo(now, d * 24 * 60);
    await ctx.prisma.cameraStatusHistory.createMany({
      data: [
        { cameraId: cam.id, fromStatus: "ACTIVE", toStatus: "OFFLINE", changedAt: days(11) },
        { cameraId: cam.id, fromStatus: "OFFLINE", toStatus: "ACTIVE", changedAt: days(10) },
      ],
    });

    const week = await admin.get(URL).query({ cameraId: cam.id, period: "7d" }).expect(200);
    expect(week.body.total).toBe(0);
    expect(week.body.items).toEqual([]);

    const month = await admin.get(URL).query({ cameraId: cam.id, period: "30d" }).expect(200);
    expect(month.body.total).toBe(1);
    expect(month.body.items[0]).toMatchObject({
      startedAt: days(11).toISOString(),
      endedAt: days(10).toISOString(),
      endReason: "Reprise des images",
    });
  });

  it("pagine de la plus récente à la plus ancienne", async () => {
    const now = new Date();
    const cam = await camera("Accueil instable", "ACTIVE", minutesAgo(now, 1));
    const hours = (h: number) => minutesAgo(now, h * 60);
    await ctx.prisma.cameraStatusHistory.createMany({
      data: [5, 3, 1].flatMap((h) => [
        {
          cameraId: cam.id,
          fromStatus: "ACTIVE" as const,
          toStatus: "OFFLINE" as const,
          changedAt: hours(h),
        },
        {
          cameraId: cam.id,
          fromStatus: "OFFLINE" as const,
          toStatus: "ACTIVE" as const,
          changedAt: hours(h - 0.5),
        },
      ]),
    });

    const page2 = await admin.get(URL).query({ cameraId: cam.id, limit: 1, page: 2 }).expect(200);
    expect(page2.body).toMatchObject({ total: 3, page: 2, limit: 1 });
    expect(page2.body.items[0].startedAt).toBe(hours(3).toISOString());

    // Au-delà de la dernière page : aucune ligne, mais le total reste juste.
    const beyond = await admin.get(URL).query({ cameraId: cam.id, limit: 2, page: 5 }).expect(200);
    expect(beyond.body).toMatchObject({ items: [], total: 3 });
  });

  it("refuse des paramètres invalides", async () => {
    await admin.get(URL).query({ cameraId: "pas-un-uuid" }).expect(400);
    const period = await admin.get(URL).query({ period: "1y" }).expect(400);
    expect(period.body.message).toBe("Période inconnue.");
    await admin.get(URL).query({ limit: 500 }).expect(400);
  });

  it("est réservé à HOMNET : refusé sans session et pour un client", async () => {
    await ctx.http().get(URL).expect(401);
    await clientUser.get(URL).expect(403);
  });
});

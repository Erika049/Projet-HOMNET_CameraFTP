import { Readable } from "node:stream";
import type TestAgent from "supertest/lib/agent";
import { MinioStorageService } from "../src/storage/minio-storage.service";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const GIB = 1024n * 1024n * 1024n;

describe("Portail client (e2e)", () => {
  let ctx: TestContext;
  let agent: TestAgent;
  let clientId: string;
  let cameraId: string;
  let otherCameraId: string;
  let imageId: string;
  let otherImageId: string;
  let folderId: string;
  let planId: string;
  let folderDay: string;

  beforeAll(async () => {
    ctx = await createTestApp();

    const login = `portal-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Chantier E2E",
        contactName: "Awa Kamga",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientId = client.id;

    const user = await createUser(ctx.prisma, "CLIENT", { clientId, login });
    const plan = await ctx.prisma.plan.upsert({
      where: { code: "PREMIUM" },
      update: {
        name: "Premium",
        maxCameras: 10,
        minCaptureIntervalSec: 1,
        maxImageWidth: 1920,
        maxImageHeight: 1080,
        retentionDays: 7,
        extendedRetentionDays: 30,
        storageQuotaBytes: 500n * GIB,
        maxConcurrentVideoJobs: 2,
        maxStoredVideos: 50,
        supportChannels: ["EMAIL", "PHONE"],
      },
      create: {
        code: "PREMIUM",
        name: "Premium",
        maxCameras: 10,
        minCaptureIntervalSec: 1,
        maxImageWidth: 1920,
        maxImageHeight: 1080,
        retentionDays: 7,
        extendedRetentionDays: 30,
        storageQuotaBytes: 500n * GIB,
        maxConcurrentVideoJobs: 2,
        maxStoredVideos: 50,
        supportChannels: ["EMAIL", "PHONE"],
      },
    });
    planId = plan.id;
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
        name: "Chantier Bonapriso - Grue",
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
        captureIntervalSeconds: 1,
        lastImageAt: new Date(),
      },
    });
    cameraId = camera.id;

    const otherLogin = `other-${uid()}`;
    const otherClient = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login: otherLogin,
        name: "Autre client",
        email: `${otherLogin}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${otherLogin}/`,
      },
    });
    const otherCamera = await ctx.prisma.camera.create({
      data: {
        clientId: otherClient.id,
        name: "Caméra privée",
        serialNumber: `SN-${uid()}`,
        manufacturer: "OTHER",
        status: "ACTIVE",
      },
    });
    otherCameraId = otherCamera.id;

    const capturedAt = new Date(Date.now() - 600_000);
    const receivedAt = new Date(Date.now() - 300_000);
    const now = new Date();
    const folder = await ctx.prisma.dayFolder.create({
      data: {
        clientId,
        cameraId,
        day: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())),
        imageCount: 1,
        totalBytes: 240_000,
        firstImageAt: capturedAt,
        lastImageAt: receivedAt,
        currentUntil: new Date(now.getTime() + 7 * 86_400_000),
        retentionEndsAt: new Date(now.getTime() + 37 * 86_400_000),
      },
    });
    const image = await ctx.prisma.image.create({
      data: {
        clientId,
        cameraId,
        folderId: folder.id,
        objectKey: `clients/${login}/camera/${uid()}.jpg`,
        originalFilename: "capture.jpg",
        capturedAt,
        receivedAt,
        format: "JPEG",
        width: 1280,
        height: 720,
        sizeBytes: 240_000,
        sha256: "a".repeat(64),
        status: "AVAILABLE",
      },
    });
    imageId = image.id.toString();
    folderId = folder.id;
    folderDay = folder.day.toISOString().slice(0, 10);
    const otherFolder = await ctx.prisma.dayFolder.create({
      data: {
        clientId: otherClient.id,
        cameraId: otherCamera.id,
        day: folder.day,
        currentUntil: folder.currentUntil,
        retentionEndsAt: folder.retentionEndsAt,
      },
    });
    const otherImage = await ctx.prisma.image.create({
      data: {
        clientId: otherClient.id,
        cameraId: otherCamera.id,
        folderId: otherFolder.id,
        objectKey: `clients/${otherLogin}/camera/${uid()}.jpg`,
        originalFilename: "autre.jpg",
        capturedAt,
        receivedAt,
        format: "JPEG",
        width: 1280,
        height: 720,
        sizeBytes: 3,
        sha256: "b".repeat(64),
        status: "AVAILABLE",
      },
    });
    otherImageId = otherImage.id.toString();

    agent = await signIn(ctx, user.login, user.password, user.phone);
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("refuse l'accès sans session", async () => {
    await ctx.http().get("/api/v1/portal/profile").expect(401);
  });

  it("renvoie le profil, le résumé et l'offre du client connecté", async () => {
    const profile = await agent.get("/api/v1/portal/profile").expect(200);
    expect(profile.body).toMatchObject({
      displayName: expect.stringContaining("Test portal-"),
      clientName: "Chantier E2E",
      accountType: expect.stringMatching(/^Client CLI-/),
    });
    // Contact support issu des paramètres de la plateforme : chaîne, ou null s'il n'est pas renseigné.
    expect(Object.keys(profile.body.support).sort()).toEqual(["email", "phone"]);
    for (const value of Object.values(profile.body.support)) {
      expect(value === null || typeof value === "string").toBe(true);
    }

    const summary = await agent.get("/api/v1/portal/summary").expect(200);
    expect(summary.body).toMatchObject({
      camerasTotal: 1,
      camerasActive: 1,
      storageUsedBytes: 240_000,
      videosTotal: 0,
      videosInProgress: 0,
      requestsInProgress: 0,
    });
    expect(summary.body.imagesToday + summary.body.imagesYesterday).toBeGreaterThanOrEqual(1);

    const offer = await agent.get("/api/v1/portal/offer").expect(200);
    expect(offer.body).toMatchObject({
      code: "premium",
      name: "Premium",
      status: "active",
      maxCameras: 10,
      maxFrequencySeconds: 1,
      retentionStandardDays: 7,
      retentionExtraDays: 30,
      storageLabel: "500 Go",
      supportLabel: "Support E-mail et téléphone",
      maxVideos: 50,
      concurrentGenerations: 2,
    });
  });

  it("liste les images et délivre un lien de téléchargement", async () => {
    const page = await agent.get("/api/v1/portal/images").expect(200);
    expect(page.body).toMatchObject({
      total: 1,
      page: 1,
      pageSize: 24,
    });
    expect(page.body.items[0]).toMatchObject({
      id: imageId,
      cameraId,
      cameraName: "Chantier Bonapriso - Grue",
      format: "JPEG",
      sizeBytes: 240_000,
    });

    const link = await agent
      .post("/api/v1/portal/images/download")
      .send({ imageIds: [imageId] })
      .expect(200);
    expect(link.body).toMatchObject({
      fileName: expect.stringMatching(/^image-.*\.jpeg$/i),
      url: expect.stringContaining("http"),
    });
  });

  it("affiche l'image reçue de la caméra, uniquement à son propriétaire", async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const getObject = jest
      .spyOn(ctx.app.get(MinioStorageService), "getObject")
      .mockImplementation(() => Promise.resolve(Readable.from([bytes])));
    try {
      const shown = await agent
        .get(`/api/v1/portal/images/${imageId}/content`)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => done(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(shown.headers["content-type"]).toBe("image/jpeg");
      expect(shown.headers["cache-control"]).toBe("private, max-age=3600");
      expect(shown.headers["x-content-type-options"]).toBe("nosniff");
      expect(Buffer.compare(shown.body as Buffer, bytes)).toBe(0);
      expect(getObject).toHaveBeenCalledTimes(1);

      // Image d'un autre client, identifiant invalide ou inexistant : 404, rien n'est lu.
      for (const id of [otherImageId, "abc", "0", "99999999999"]) {
        const res = await agent.get(`/api/v1/portal/images/${id}/content`).expect(404);
        expect(res.body.code).toBe("IMAGE_NOT_FOUND");
      }
      await ctx.http().get(`/api/v1/portal/images/${imageId}/content`).expect(401);
      expect(getObject).toHaveBeenCalledTimes(1);
    } finally {
      getObject.mockRestore();
    }
  });

  it("fichier absent du stockage : 404 ; stockage injoignable : 503, jamais 500", async () => {
    const storage = ctx.app.get(MinioStorageService);
    const missing = Object.assign(new Error("The specified key does not exist."), {
      code: "NoSuchKey",
    });
    const down = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9000"), {
      code: "ECONNREFUSED",
    });
    const getObject = jest
      .spyOn(storage, "getObject")
      .mockRejectedValueOnce(missing)
      .mockRejectedValueOnce(down);
    try {
      const absent = await agent.get(`/api/v1/portal/images/${imageId}/content`).expect(404);
      expect(absent.body.code).toBe("IMAGE_NOT_FOUND");
      const unavailable = await agent.get(`/api/v1/portal/images/${imageId}/content`).expect(503);
      expect(unavailable.body.code).toBe("STORAGE_UNAVAILABLE");
    } finally {
      getObject.mockRestore();
    }
  });

  it("crée une demande d'export et une protection de preuves", async () => {
    const period = {
      cameraId,
      from: new Date(Date.now() - 3_600_000).toISOString(),
      to: new Date().toISOString(),
      reason: "Litige assurance",
    };

    const createdExport = await agent.post("/api/v1/portal/exports").send(period).expect(201);
    expect(createdExport.body).toMatchObject({
      cameraId,
      cameraName: "Chantier Bonapriso - Grue",
      reason: "Litige assurance",
      status: "pending_validation",
      downloadUrl: null,
    });

    const exports = await agent.get("/api/v1/portal/exports").expect(200);
    expect(exports.body).toHaveLength(1);
    expect(exports.body[0].id).toBe(createdExport.body.id);

    const createdProtection = await agent
      .post("/api/v1/portal/protections")
      .send(period)
      .expect(201);
    expect(createdProtection.body).toMatchObject({
      cameraId,
      status: "pending_validation",
      renewable: false,
      renewalRequested: false,
      activeUntil: null,
    });

    const protections = await agent.get("/api/v1/portal/protections").expect(200);
    expect(protections.body).toHaveLength(1);
    expect(protections.body[0].id).toBe(createdProtection.body.id);

    // Tableau de bord : les deux demandes apparaissent comme « en cours » (POR-02).
    const summary = await agent.get("/api/v1/portal/summary").expect(200);
    expect(summary.body.requestsInProgress).toBe(2);

    // §14 : HOMNET est prévenu de la demande d'export (console), le client en garde la trace.
    const notified = await ctx.prisma.notification.findMany({
      where: { event: "export.requested", clientId },
      select: { channel: true },
    });
    expect(notified.map((n) => n.channel).sort()).toEqual(["CONSOLE", "PORTAL"]);
  });

  it("refuse la caméra d'un autre client", async () => {
    const response = await agent
      .post("/api/v1/portal/exports")
      .send({
        cameraId: otherCameraId,
        from: new Date(Date.now() - 3_600_000).toISOString(),
        to: new Date().toISOString(),
        reason: "Tentative isolée",
      })
      .expect(404);
    expect(response.body).toMatchObject({ code: "CAMERA_NOT_FOUND" });
  });

  it("refuse une période hors des 90 derniers jours", async () => {
    const response = await agent
      .post("/api/v1/portal/protections")
      .send({
        cameraId,
        from: new Date(Date.now() - 100 * 86_400_000).toISOString(),
        to: new Date(Date.now() - 99 * 86_400_000).toISOString(),
        reason: "Période ancienne",
      })
      .expect(422);
    expect(response.body).toMatchObject({ code: "PERIOD_OUT_OF_RANGE" });
  });

  it("période masquée ou archivée par HOMNET : indisponible pour le client (CON-02)", async () => {
    const getObject = jest.spyOn(ctx.app.get(MinioStorageService), "getObject");
    try {
      for (const visibility of ["HIDDEN", "ARCHIVED"] as const) {
        await ctx.prisma.dayFolder.update({ where: { id: folderId }, data: { visibility } });

        const page = await agent.get("/api/v1/portal/images").expect(200);
        expect(page.body).toMatchObject({ total: 0, items: [], unavailableDays: [folderDay] });
        const content = await agent.get(`/api/v1/portal/images/${imageId}/content`).expect(404);
        expect(content.body.code).toBe("IMAGE_NOT_FOUND");
        await agent
          .post("/api/v1/portal/images/download")
          .send({ imageIds: [imageId] })
          .expect(404);
        const summary = await agent.get("/api/v1/portal/summary").expect(200);
        expect(summary.body.imagesToday + summary.body.imagesYesterday).toBe(0);
      }
      expect(getObject).not.toHaveBeenCalled();

      // Restaurée : de nouveau consultable, plus aucun jour indisponible.
      await ctx.prisma.dayFolder.update({
        where: { id: folderId },
        data: { visibility: "VISIBLE" },
      });
      const page = await agent.get("/api/v1/portal/images").expect(200);
      expect(page.body).toMatchObject({ total: 1, unavailableDays: [] });
    } finally {
      getObject.mockRestore();
      await ctx.prisma.dayFolder.update({
        where: { id: folderId },
        data: { visibility: "VISIBLE" },
      });
    }
  });

  it("limite mensuelle d'exports de l'offre : affichée puis appliquée (ABO-03)", async () => {
    const before = await agent.get("/api/v1/portal/offer").expect(200);
    const used: number = before.body.exportsThisMonth;
    expect(used).toBeGreaterThanOrEqual(1);
    await ctx.prisma.plan.update({ where: { id: planId }, data: { maxExportsPerMonth: used } });
    try {
      const offer = await agent.get("/api/v1/portal/offer").expect(200);
      expect(offer.body).toMatchObject({ maxExportsPerMonth: used, exportsThisMonth: used });

      const refused = await agent
        .post("/api/v1/portal/exports")
        .send({
          cameraId,
          from: new Date(Date.now() - 3_600_000).toISOString(),
          to: new Date().toISOString(),
          reason: "Encore une",
        })
        .expect(422);
      expect(refused.body.code).toBe("EXPORT_MONTHLY_LIMIT");
      const exports = await agent.get("/api/v1/portal/exports").expect(200);
      expect(exports.body).toHaveLength(used);
    } finally {
      await ctx.prisma.plan.update({ where: { id: planId }, data: { maxExportsPerMonth: null } });
    }
  });
});

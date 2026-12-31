import { Client as MinioClient } from "minio";
import type TestAgent from "supertest/lib/agent";
import { PlatformSettingsService } from "../src/common/settings/platform-settings.service";
import { MinioService } from "../src/common/storage/minio.service";
import { ExportGenerationService } from "../src/modules/exports/export-generation.service";
import { TerminationPurgeService } from "../src/modules/retention/termination-purge.service";
import {
  createTestApp,
  createUser,
  signIn,
  type TestContext,
  uid,
  uniquePhone,
} from "./support/app";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/**
 * Exports d'archives (CON-05, §10.6, PC-9) sur base et MinIO réels : création par HOMNET,
 * fenêtres d'export, génération du ZIP et de son manifeste, téléchargement, expiration à
 * 7 jours, échecs ; puis suppression des images d'un client résilié en fin de fenêtre.
 */
describe("Exports d'archives (e2e)", () => {
  let ctx: TestContext;
  let storage: MinioService;
  let generation: ExportGenerationService;
  let purge: TerminationPurgeService;
  let admin: TestAgent;
  let support: TestAgent;
  let adminId: string;
  const tag = uid();
  const keys: string[] = [];
  const now = new Date();
  const clients: string[] = [];

  async function owner(
    name: string,
    extra: { status?: "ACTIVE" | "TERMINATED"; exportEndsAt?: Date } = {},
  ) {
    const login = `export-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name,
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: extra.status ?? "ACTIVE",
        exportEndsAt: extra.exportEndsAt,
        storagePrefix: `e2e-exports/${tag}/${login}/`,
      },
    });
    clients.push(client.id);
    const camera = await ctx.prisma.camera.create({
      data: {
        clientId: client.id,
        name: `Caméra ${name}`,
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
      },
    });
    return { clientId: client.id, cameraId: camera.id };
  }

  /** Dossier reçu il y a `daysAgo` jours (archivé et masqué au client au-delà de J7). */
  async function folder(o: { clientId: string; cameraId: string }, daysAgo: number) {
    const day = new Date(Math.floor((now.getTime() - daysAgo * DAY) / DAY) * DAY);
    return ctx.prisma.dayFolder.create({
      data: {
        clientId: o.clientId,
        cameraId: o.cameraId,
        day,
        retentionStage: daysAgo > 7 ? "END_OF_RETENTION" : "CURRENT",
        visibility: daysAgo > 7 ? "ARCHIVED" : "VISIBLE",
        currentUntil: new Date(day.getTime() + 8 * DAY),
        retentionEndsAt: new Date(day.getTime() + 97 * DAY),
      },
    });
  }

  async function image(
    o: { clientId: string; cameraId: string },
    f: { id: string; day: Date },
    name: string,
    hour: number,
    options: { stored?: boolean } = {},
  ) {
    const key = `e2e-exports/${tag}/${name}.jpg`;
    const content = Buffer.from(`contenu-${name}-${tag}`);
    if (options.stored !== false) {
      keys.push(key);
      await storage.putObject(key, content, "image/jpeg");
    }
    const at = new Date(f.day.getTime() + hour * HOUR);
    const created = await ctx.prisma.image.create({
      data: {
        clientId: o.clientId,
        cameraId: o.cameraId,
        folderId: f.id,
        receivedAt: at,
        capturedAt: at,
        originalFilename: `${name}.jpg`,
        objectKey: key,
        format: "JPEG",
        width: 640,
        height: 480,
        sizeBytes: content.length,
        sha256: `${tag}${name}`.padEnd(64, "0").slice(0, 64),
      },
    });
    await ctx.prisma.dayFolder.update({
      where: { id: f.id },
      data: { imageCount: { increment: 1 }, totalBytes: { increment: BigInt(content.length) } },
    });
    return { ...created, content };
  }

  const exists = (key: string) =>
    storage.getObjectBuffer(key).then(
      () => true,
      () => false,
    );
  const exportOf = (id: string) => ctx.prisma.exportRequest.findUniqueOrThrow({ where: { id } });

  const createBody = (o: { clientId: string; cameraId: string | null }, from: Date, to: Date) => ({
    clientId: o.clientId,
    cameraId: o.cameraId,
    from: from.toISOString(),
    to: to.toISOString(),
    reason: "Demande du client par téléphone",
  });

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(MinioService);
    generation = ctx.app.get(ExportGenerationService);
    purge = ctx.app.get(TerminationPurgeService);
    const minio = new MinioClient({
      endPoint: process.env.MINIO_ENDPOINT ?? "localhost",
      port: Number(process.env.MINIO_PORT ?? 9000),
      useSSL: process.env.MINIO_USE_SSL === "true",
      accessKey: process.env.MINIO_ACCESS_KEY ?? "",
      secretKey: process.env.MINIO_SECRET_KEY ?? "",
    });
    const region = process.env.MINIO_REGION ?? "us-east-1";
    if (!(await minio.bucketExists(storage.bucket))) await minio.makeBucket(storage.bucket, region);
    // Contrôle des exports en cours actif, quel que soit l'état laissé par d'autres fichiers.
    ctx.app.get(PlatformSettingsService).setCached("retention.check_pending_requests", true);
    const a = await createUser(ctx.prisma, "ADMIN");
    adminId = a.id;
    admin = await signIn(ctx, a.login, a.password, a.phone);
    const s = await createUser(ctx.prisma, "SUPPORT");
    support = await signIn(ctx, s.login, s.password, s.phone);
  });

  afterAll(async () => {
    const archives = await ctx.prisma.exportRequest.findMany({
      where: { clientId: { in: clients }, objectKey: { not: null } },
      select: { objectKey: true },
    });
    await storage
      .removeObjectsOrThrow([...keys, ...archives.map((e) => e.objectKey as string)])
      .catch(() => undefined);
    await ctx.close();
  });

  describe("création par HOMNET", () => {
    it("crée un export validé d'office, journalisé, pour un client actif", async () => {
      const o = await owner("Actif");
      const f = await folder(o, 20);
      await image(o, f, "actif-a", 9);

      const res = await admin
        .post("/api/v1/admin/requests/exports")
        .send(createBody(o, f.day, new Date(f.day.getTime() + DAY - 1)))
        .expect(201);

      const created = await exportOf(res.body.id);
      expect(created).toMatchObject({
        status: "APPROVED",
        origin: "ADMIN",
        requestedById: adminId,
        reviewedById: adminId,
      });
      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: "export.created", entityId: res.body.id },
      });
      expect(audit.details).toMatchObject({ origin: "ADMIN", images: 1 });
    });

    it("refuse le support, une période invalide et une période sans image", async () => {
      const o = await owner("Refus");
      const f = await folder(o, 3);
      await image(o, f, "refus-a", 9);
      const end = new Date(f.day.getTime() + DAY - 1);

      await support
        .post("/api/v1/admin/requests/exports")
        .send(createBody(o, f.day, end))
        .expect(403);
      await admin
        .post("/api/v1/admin/requests/exports")
        .send(createBody(o, end, f.day))
        .expect(400);
      await admin
        .post("/api/v1/admin/requests/exports")
        .send(createBody(o, new Date(f.day.getTime() - 100 * DAY), end))
        .expect(400);
      const empty = await admin
        .post("/api/v1/admin/requests/exports")
        .send(
          createBody(o, new Date(f.day.getTime() - 5 * DAY), new Date(f.day.getTime() - 4 * DAY)),
        )
        .expect(422);
      expect(empty.body.code).toBe("NO_IMAGES_IN_PERIOD");
      expect(await ctx.prisma.exportRequest.count({ where: { clientId: o.clientId } })).toBe(0);
    });

    it("applique la fenêtre d'export d'un client résilié (PC-9)", async () => {
      const open = await owner("Résilié ouvert", {
        status: "TERMINATED",
        exportEndsAt: new Date(now.getTime() + 10 * DAY),
      });
      const fo = await folder(open, 40);
      await image(open, fo, "resilie-ouvert", 9);
      const res = await admin
        .post("/api/v1/admin/requests/exports")
        .send(createBody({ ...open, cameraId: null }, fo.day, new Date(fo.day.getTime() + DAY - 1)))
        .expect(201);
      expect((await exportOf(res.body.id)).origin).toBe("TERMINATION");

      const closed = await owner("Résilié clos", {
        status: "TERMINATED",
        exportEndsAt: new Date(now.getTime() - DAY),
      });
      const fc = await folder(closed, 40);
      await image(closed, fc, "resilie-clos", 9);
      const refused = await admin
        .post("/api/v1/admin/requests/exports")
        .send(createBody(closed, fc.day, new Date(fc.day.getTime() + DAY - 1)))
        .expect(422);
      expect(refused.body.code).toBe("EXPORT_WINDOW_CLOSED");
    });

    it("refuse de valider une demande dont la fenêtre est close", async () => {
      const o = await owner("Validation close", {
        status: "TERMINATED",
        exportEndsAt: new Date(now.getTime() - HOUR),
      });
      const f = await folder(o, 40);
      await image(o, f, "validation-close", 9);
      const request = await ctx.prisma.exportRequest.create({
        data: {
          clientId: o.clientId,
          cameraId: o.cameraId,
          periodStart: f.day,
          periodEnd: new Date(f.day.getTime() + DAY - 1),
          reason: "Avant résiliation",
        },
      });
      const res = await admin
        .post(`/api/v1/admin/requests/exports/${request.id}/approve`)
        .expect(422);
      expect(res.body.code).toBe("EXPORT_WINDOW_CLOSED");
      expect((await exportOf(request.id)).status).toBe("REQUESTED");
    });
  });

  describe("décision sur une demande du client", () => {
    it("prévient le client de la validation, puis du refus avec son motif", async () => {
      const o = await owner("Décision");
      await createUser(ctx.prisma, "CLIENT", { clientId: o.clientId });
      const f = await folder(o, 3);
      await image(o, f, "decision", 9);
      const ask = () =>
        ctx.prisma.exportRequest.create({
          data: {
            clientId: o.clientId,
            cameraId: o.cameraId,
            periodStart: f.day,
            periodEnd: new Date(f.day.getTime() + DAY - 1),
            reason: "Demande client",
          },
        });
      const approved = await ask();
      const rejected = await ask();

      await admin.post(`/api/v1/admin/requests/exports/${approved.id}/approve`).expect(200);
      await admin
        .post(`/api/v1/admin/requests/exports/${rejected.id}/reject`)
        .send({ reason: "Période couverte par une autre demande" })
        .expect(200);

      const sent = await ctx.prisma.notification.findMany({
        where: { clientId: o.clientId, channel: "PORTAL", event: { startsWith: "export." } },
        select: { event: true, body: true },
      });
      expect(sent.map((n) => n.event).sort()).toEqual(["export.approved", "export.rejected"]);
      expect(sent.find((n) => n.event === "export.rejected")?.body).toContain(
        "Période couverte par une autre demande",
      );
    });
  });

  describe("génération", () => {
    it("génère le ZIP et son manifeste, puis le rend téléchargeable 7 jours", async () => {
      const o = await owner("Archive");
      const f = await folder(o, 30);
      const a = await image(o, f, "archive-a", 8);
      const b = await image(o, f, "archive-b", 14);
      const created = await admin
        .post("/api/v1/admin/requests/exports")
        .send(createBody(o, f.day, new Date(f.day.getTime() + DAY - 1)))
        .expect(201);
      const id: string = created.body.id;

      const result = await generation.run(new Date(), 30_000, { exportIds: [id] });
      expect(result.generated).toBe(1);

      const ready = await exportOf(id);
      expect(ready.status).toBe("READY");
      expect(ready.objectKey).toBe(
        `e2e-exports/${tag}/${(await ctx.prisma.client.findUniqueOrThrow({ where: { id: o.clientId } })).login}/exports/${id}.zip`,
      );
      expect(ready.readyAt).not.toBeNull();
      const window = (ready.downloadUntil as Date).getTime() - (ready.readyAt as Date).getTime();
      expect(window).toBe(7 * DAY);

      const zip = await storage.getObjectBuffer(ready.objectKey as string);
      expect(Number(ready.sizeBytes)).toBe(zip.length);
      expect(zip.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
      // Entrées stockées sans recompression : contenus et manifeste lisibles dans l'archive.
      const text = zip.toString("utf8");
      expect(text).toContain(a.content.toString());
      expect(text).toContain(b.content.toString());
      expect(text).toContain("manifeste.csv");
      expect(text).toContain("empreinte_sha256_original");
      expect(text).toContain(a.sha256);
      expect(text).toContain(`-${a.id}.jpeg`);

      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { action: "export.generated", entityId: id },
      });
      expect(audit.details).toMatchObject({ images: 2, missing: 0, sizeBytes: zip.length });

      // Console : détail de l'archive et lien signé, qui sert bien le ZIP.
      const list = await admin
        .get("/api/v1/admin/requests")
        .query({ kind: "EXPORT", tab: "ongoing", limit: 100 })
        .expect(200);
      const item = list.body.items.find((it: { id: string }) => it.id === id);
      expect(item.export).toMatchObject({
        origin: "ADMIN",
        downloadable: true,
        sizeBytes: zip.length,
        failureReason: null,
      });
      const link = await admin.get(`/api/v1/admin/requests/exports/${id}/download`).expect(200);
      expect(link.body.fileName).toMatch(/^export-.+\.zip$/);
      const served = Buffer.from(await (await fetch(link.body.url)).arrayBuffer());
      expect(served.equals(zip)).toBe(true);
      expect(
        await ctx.prisma.auditLog.count({ where: { action: "file.link_issued", entityId: id } }),
      ).toBe(1);
      await support.get(`/api/v1/admin/requests/exports/${id}/download`).expect(403);

      // Au terme des 7 jours : archive supprimée, demande expirée, lien refusé.
      const later = await generation.run(new Date(now.getTime() + 8 * DAY), 30_000, {
        exportIds: [id],
      });
      expect(later.expired).toBe(1);
      const expired = await exportOf(id);
      expect(expired.status).toBe("EXPIRED");
      expect(expired.objectKey).toBeNull();
      expect(await exists(ready.objectKey as string)).toBe(false);
      await admin.get(`/api/v1/admin/requests/exports/${id}/download`).expect(422);
      expect(
        await ctx.prisma.auditLog.count({ where: { action: "export.expired", entityId: id } }),
      ).toBe(1);
    });

    it("passe en échec, avec son motif, une demande sans image conservée", async () => {
      const o = await owner("Vide");
      const f = await folder(o, 30);
      const request = await ctx.prisma.exportRequest.create({
        data: {
          clientId: o.clientId,
          cameraId: o.cameraId,
          periodStart: f.day,
          periodEnd: new Date(f.day.getTime() + DAY - 1),
          reason: "Images supprimées depuis",
          status: "APPROVED",
          reviewedAt: new Date(),
        },
      });

      const result = await generation.run(new Date(), 30_000, { exportIds: [request.id] });

      expect(result.failed).toBe(1);
      const failed = await exportOf(request.id);
      expect(failed.status).toBe("FAILED");
      expect(failed.failureReason).toMatch(/^Aucune image/);
      expect(
        await ctx.prisma.auditLog.count({
          where: { action: "export.failed", entityId: request.id },
        }),
      ).toBe(1);
    });

    it("échoue sans archive résiduelle quand aucun fichier n'est lisible", async () => {
      const o = await owner("Fichiers manquants");
      const f = await folder(o, 30);
      await image(o, f, "manquant", 9, { stored: false });
      const request = await ctx.prisma.exportRequest.create({
        data: {
          clientId: o.clientId,
          cameraId: o.cameraId,
          periodStart: f.day,
          periodEnd: new Date(f.day.getTime() + DAY - 1),
          reason: "Fichier perdu",
          status: "APPROVED",
          reviewedAt: new Date(),
        },
        include: { client: true },
      });

      await generation.run(new Date(), 30_000, { exportIds: [request.id] });

      const failed = await exportOf(request.id);
      expect(failed.status).toBe("FAILED");
      expect(failed.objectKey).toBeNull();
      expect(await exists(`${request.client.storagePrefix}exports/${request.id}.zip`)).toBe(false);
    });

    it("remet en file une génération interrompue depuis plus d'une heure", async () => {
      const o = await owner("Interrompu");
      const f = await folder(o, 30);
      await image(o, f, "interrompu", 9);
      const request = await ctx.prisma.exportRequest.create({
        data: {
          clientId: o.clientId,
          cameraId: o.cameraId,
          periodStart: f.day,
          periodEnd: new Date(f.day.getTime() + DAY - 1),
          reason: "Redémarrage",
          status: "PROCESSING",
        },
      });

      // Vue « deux heures plus tard » : reprise puis génération dans le même passage.
      const result = await generation.run(new Date(now.getTime() + 2 * HOUR), 30_000, {
        exportIds: [request.id],
      });

      expect(result.requeued).toBe(1);
      expect(result.generated).toBe(1);
      expect((await exportOf(request.id)).status).toBe("READY");
    });
  });

  describe("portail : export d'images archivées", () => {
    it("accepte une demande portant sur des images sorties de l'espace courant", async () => {
      const o = await owner("Portail");
      const f = await folder(o, 20);
      await image(o, f, "portail-archive", 9);
      const c = await createUser(ctx.prisma, "CLIENT", { clientId: o.clientId });
      const client = await signIn(ctx, c.login, c.password, c.phone);

      await client
        .post("/api/v1/portal/exports")
        .send({
          cameraId: o.cameraId,
          from: f.day.toISOString(),
          to: new Date(f.day.getTime() + DAY - 1).toISOString(),
          reason: "Dossier assurance",
        })
        .expect(201);
    });
  });

  describe("purge après résiliation (PC-9)", () => {
    it("supprime les images en fin de fenêtre, garde les protégées et marque la purge", async () => {
      const o = await owner("Purge", {
        status: "TERMINATED",
        exportEndsAt: new Date(now.getTime() - HOUR),
      });
      const f = await folder(o, 50);
      const free = await image(o, f, "purge-libre", 8);
      const guarded = await image(o, f, "purge-protegee", 15);
      const protection = await ctx.prisma.evidenceProtection.create({
        data: {
          clientId: o.clientId,
          cameraId: o.cameraId,
          periodStart: new Date(f.day.getTime() + 14 * HOUR),
          periodEnd: new Date(f.day.getTime() + 16 * HOUR),
          reason: "Litige",
          status: "ACTIVE",
        },
      });

      const first = await purge.run(now, { clientIds: [o.clientId] });
      expect(first).toMatchObject({ partial: 1, imagesDeleted: 1, imagesProtected: 1 });
      expect(await exists(free.objectKey)).toBe(false);
      expect(await exists(guarded.objectKey)).toBe(true);
      const afterFirst = await ctx.prisma.client.findUniqueOrThrow({ where: { id: o.clientId } });
      expect(afterFirst.imagesPurgedAt).toBeNull();
      expect(
        (await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id: f.id } })).imageCount,
      ).toBe(1);

      // Protection levée : le passage suivant termine la purge.
      await ctx.prisma.evidenceProtection.update({
        where: { id: protection.id },
        data: { status: "LIFTED" },
      });
      const second = await purge.run(now, { clientIds: [o.clientId] });
      expect(second).toMatchObject({ purged: 1, imagesDeleted: 1 });
      expect(await exists(guarded.objectKey)).toBe(false);
      const done = await ctx.prisma.client.findUniqueOrThrow({ where: { id: o.clientId } });
      expect(done.imagesPurgedAt).not.toBeNull();
      const emptied = await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id: f.id } });
      expect(emptied).toMatchObject({ retentionStage: "DELETED", imageCount: 0, totalBytes: 0n });
      const audits = await ctx.prisma.auditLog.findMany({
        where: { action: "client.images_purged", clientId: o.clientId },
        orderBy: { occurredAt: "asc" },
      });
      expect(audits.map((a) => (a.details as { outcome: string }).outcome)).toEqual([
        "PARTIAL",
        "PURGED",
      ]);

      // Purge terminée : le client n'est plus repris.
      expect((await purge.run(now, { clientIds: [o.clientId] })).clients).toBe(0);
    });

    it("reporte la purge tant qu'un export est en cours et ignore une fenêtre ouverte", async () => {
      const busy = await owner("Purge reportée", {
        status: "TERMINATED",
        exportEndsAt: new Date(now.getTime() - HOUR),
      });
      const fb = await folder(busy, 50);
      const kept = await image(busy, fb, "purge-reportee", 9);
      await ctx.prisma.exportRequest.create({
        data: {
          clientId: busy.clientId,
          cameraId: busy.cameraId,
          periodStart: fb.day,
          periodEnd: new Date(fb.day.getTime() + DAY - 1),
          reason: "Dernier export",
          status: "PROCESSING",
          origin: "TERMINATION",
        },
      });
      const open = await owner("Fenêtre ouverte", {
        status: "TERMINATED",
        exportEndsAt: new Date(now.getTime() + DAY),
      });
      const fo = await folder(open, 50);
      const untouched = await image(open, fo, "fenetre-ouverte", 9);

      const result = await purge.run(now, { clientIds: [busy.clientId, open.clientId] });

      expect(result).toMatchObject({ clients: 1, postponed: 1, imagesDeleted: 0 });
      expect(await exists(kept.objectKey)).toBe(true);
      expect(await exists(untouched.objectKey)).toBe(true);
    });
  });
});

import { Client as MinioClient } from "minio";
import { PlatformSettingsService } from "../src/common/settings/platform-settings.service";
import { MinioService } from "../src/common/storage/minio.service";
import { RetentionDeletionService } from "../src/modules/retention/retention-deletion.service";
import { createTestApp, type TestContext, uid, uniquePhone } from "./support/app";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/**
 * Suppression définitive contrôlée à l'issue du délai de grâce (CON-04 / PH-54, CON-07 /
 * PH-38) sur base et MinIO réels : contrôles abonnement, exports en cours, protections des
 * preuves, réglage « Vérifier les exports », traçabilité.
 */
describe("Suppression définitive contrôlée (e2e)", () => {
  let ctx: TestContext;
  let storage: MinioService;
  let service: RetentionDeletionService;
  const tag = uid();
  const keys: string[] = [];
  const now = new Date();
  /** Clients créés par ce fichier : les passages ne touchent qu'eux. */
  const clients: string[] = [];

  async function owner(name: string, retention?: { retentionDays: number; extended: number }) {
    const login = `suppr-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name,
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clients.push(client.id);
    if (retention) {
      const plan = await ctx.prisma.plan.create({
        data: {
          code: `E2E-D-${uid().toUpperCase()}`,
          name: `Offre ${name}`,
          retentionDays: retention.retentionDays,
          extendedRetentionDays: retention.extended,
          supportChannels: ["EMAIL"],
        },
      });
      await ctx.prisma.subscription.create({
        data: {
          clientId: client.id,
          planId: plan.id,
          status: "ACTIVE",
          startsAt: new Date(now.getTime() - 300 * DAY),
        },
      });
    }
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

  /** Dossier reçu il y a 100 jours, en grâce échue (ou non échue si `graceEndsAt` est futur). */
  async function graceFolder(
    o: { clientId: string; cameraId: string },
    graceEndsAt = new Date(now.getTime() - HOUR),
  ) {
    const day = new Date(Math.floor((now.getTime() - 100 * DAY) / DAY) * DAY);
    return ctx.prisma.dayFolder.create({
      data: {
        clientId: o.clientId,
        cameraId: o.cameraId,
        day,
        retentionStage: "GRACE",
        visibility: "HIDDEN",
        currentUntil: new Date(day.getTime() + 8 * DAY),
        retentionEndsAt: graceEndsAt,
        graceEndsAt,
      },
    });
  }

  async function image(
    o: { clientId: string; cameraId: string },
    folder: { id: string; day: Date },
    name: string,
    hour: number,
    withThumbnail = false,
  ) {
    const key = `e2e-suppression/${tag}/${name}.jpg`;
    const thumb = withThumbnail ? `e2e-suppression/${tag}/${name}-vignette.jpg` : null;
    for (const k of [key, thumb]) {
      if (!k) continue;
      keys.push(k);
      await storage.putObject(k, Buffer.from(name), "image/jpeg");
    }
    const receivedAt = new Date(folder.day.getTime() + hour * HOUR);
    const created = await ctx.prisma.image.create({
      data: {
        clientId: o.clientId,
        cameraId: o.cameraId,
        folderId: folder.id,
        receivedAt,
        capturedAt: receivedAt,
        originalFilename: `${name}.jpg`,
        objectKey: key,
        thumbnailKey: thumb,
        format: "JPEG",
        width: 640,
        height: 480,
        sizeBytes: name.length,
        sha256: `${tag}${name}`.padEnd(64, "0").slice(0, 64),
      },
    });
    await ctx.prisma.dayFolder.update({
      where: { id: folder.id },
      data: { imageCount: { increment: 1 }, totalBytes: { increment: BigInt(name.length) } },
    });
    return created;
  }

  /** Comme Paramètres → Conservation : base mise à jour et cache rafraîchi. */
  async function setCheckPending(value: boolean) {
    await ctx.prisma.setting.update({
      where: { key: "retention.check_pending_requests" },
      data: { value },
    });
    ctx.app.get(PlatformSettingsService).setCached("retention.check_pending_requests", value);
  }

  const exists = (key: string) =>
    storage.getObjectBuffer(key).then(
      () => true,
      () => false,
    );
  const folderOf = (id: string) => ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id } });
  const imageCount = (folderId: string) => ctx.prisma.image.count({ where: { folderId } });

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(MinioService);
    service = ctx.app.get(RetentionDeletionService);
    const admin = new MinioClient({
      endPoint: process.env.MINIO_ENDPOINT ?? "localhost",
      port: Number(process.env.MINIO_PORT ?? 9000),
      useSSL: process.env.MINIO_USE_SSL === "true",
      accessKey: process.env.MINIO_ACCESS_KEY ?? "",
      secretKey: process.env.MINIO_SECRET_KEY ?? "",
    });
    const region = process.env.MINIO_REGION ?? "us-east-1";
    if (!(await admin.bucketExists(storage.bucket))) await admin.makeBucket(storage.bucket, region);
  });

  afterAll(async () => {
    await setCheckPending(true);
    await storage.removeObjectsOrThrow(keys).catch(() => undefined);
    await ctx.close();
  });

  it("supprime fichiers et images d'un dossier échu, le solde et le journalise", async () => {
    const o = await owner("Échu");
    const folder = await graceFolder(o);
    const a = await image(o, folder, "echu-a", 9, true);
    const b = await image(o, folder, "echu-b", 10);

    await service.run(now, { clientIds: clients });

    expect(await imageCount(folder.id)).toBe(0);
    expect(await exists(a.objectKey)).toBe(false);
    expect(await exists(a.thumbnailKey as string)).toBe(false);
    expect(await exists(b.objectKey)).toBe(false);
    const after = await folderOf(folder.id);
    expect(after.retentionStage).toBe("DELETED");
    expect(after.deletedAt).not.toBeNull();
    expect(after.imageCount).toBe(0);
    expect(after.totalBytes).toBe(0n);
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: "retention.folder_deleted", entityId: folder.id },
    });
    expect(audit.details).toMatchObject({
      outcome: "DELETED",
      imagesDeleted: 2,
      imagesProtected: 0,
    });
  });

  it("garde les images protégées et laisse le dossier en grâce jusqu'à la levée", async () => {
    const o = await owner("Protégé");
    const folder = await graceFolder(o);
    const free = await image(o, folder, "libre", 8);
    const guarded = await image(o, folder, "protegee", 15);
    const protection = await ctx.prisma.evidenceProtection.create({
      data: {
        clientId: o.clientId,
        cameraId: o.cameraId,
        periodStart: new Date(guarded.receivedAt.getTime() - 60_000),
        periodEnd: new Date(guarded.receivedAt.getTime() + 60_000),
        reason: "Incident e2e",
        status: "ACTIVE",
      },
    });

    await service.run(now, { clientIds: clients });
    expect(await exists(free.objectKey)).toBe(false);
    expect(await exists(guarded.objectKey)).toBe(true);
    let after = await folderOf(folder.id);
    expect(after.retentionStage).toBe("GRACE");
    expect(after.imageCount).toBe(1);
    expect(after.totalBytes).toBe(BigInt(guarded.sizeBytes));

    // Nouveau passage sans levée : rien à supprimer, rien de journalisé en plus.
    await service.run(now, { clientIds: clients });
    expect(
      await ctx.prisma.auditLog.count({
        where: { action: "retention.folder_deleted", entityId: folder.id },
      }),
    ).toBe(1);

    await ctx.prisma.evidenceProtection.update({
      where: { id: protection.id },
      data: { status: "LIFTED", liftedAt: now },
    });
    await service.run(now, { clientIds: clients });
    after = await folderOf(folder.id);
    expect(after.retentionStage).toBe("DELETED");
    expect(await exists(guarded.objectKey)).toBe(false);
  });

  it("reporte pendant un export en cours, sauf si le contrôle est désactivé dans Paramètres", async () => {
    const o = await owner("Exporté");
    const folder = await graceFolder(o);
    const img = await image(o, folder, "exportee", 12);
    await ctx.prisma.exportRequest.create({
      data: {
        clientId: o.clientId,
        cameraId: null,
        periodStart: new Date(folder.day.getTime() - DAY),
        periodEnd: new Date(folder.day.getTime() + DAY),
        status: "PROCESSING",
      },
    });

    await service.run(now, { clientIds: clients });
    expect(await imageCount(folder.id)).toBe(1);
    expect(await exists(img.objectKey)).toBe(true);
    expect((await folderOf(folder.id)).retentionStage).toBe("GRACE");

    await setCheckPending(false);
    await service.run(now, { clientIds: clients });
    expect((await folderOf(folder.id)).retentionStage).toBe("DELETED");
    expect(await exists(img.objectKey)).toBe(false);
    const audit = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: "retention.folder_deleted", entityId: folder.id },
    });
    expect(audit.details).toMatchObject({ outcome: "DELETED", exportsChecked: false });
    await setCheckPending(true);
  });

  it("n'efface rien avant l'échéance ni tant que l'offre du client conserve le jour", async () => {
    const o = await owner("Pas encore");
    const notYet = await graceFolder(o, new Date(now.getTime() + DAY));
    const kept = await image(o, notYet, "pas-encore", 9);

    const enterprise = await owner("Entreprise", { retentionDays: 7, extended: 200 });
    const long = await graceFolder(enterprise);
    const longImage = await image(enterprise, long, "longue-duree", 9);

    await service.run(now, { clientIds: clients });

    expect(await exists(kept.objectKey)).toBe(true);
    expect((await folderOf(notYet.id)).retentionStage).toBe("GRACE");
    expect(await exists(longImage.objectKey)).toBe(true);
    expect((await folderOf(long.id)).retentionStage).toBe("GRACE");
  });
});

import { Client as MinioClient } from "minio";
import { MinioService } from "../src/common/storage/minio.service";
import { FormerImagesPurgeService } from "../src/modules/purges/former-images-purge.service";
import { QuarantinePurgeService } from "../src/modules/purges/quarantine-purge.service";
import { createTestApp, createUser, type TestContext, uid, uniquePhone } from "./support/app";

const DAY = 86_400_000;

/**
 * Purges automatiques sur base et MinIO réels : images d'avant transfert à J+30 (CON-08, PC-9)
 * avec contrôle des protections, et fichiers de quarantaine expirés. Tous les objets du test
 * sont sous des préfixes uniques ; la purge de quarantaine est limitée au préfixe du test.
 */
describe("Purges automatiques (e2e)", () => {
  let ctx: TestContext;
  let storage: MinioService;
  const keys: string[] = [];
  const tag = uid();

  async function client(name: string) {
    const login = `purge-${uid()}`;
    return ctx.prisma.client.create({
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
  }

  async function exists(key: string): Promise<boolean> {
    return storage.getObjectBuffer(key).then(
      () => true,
      () => false,
    );
  }

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(MinioService);
    // Le bucket est créé par le worker au démarrage : absent d'un MinIO neuf (CI).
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
    await storage.removeObjectsOrThrow(keys).catch(() => undefined);
    await ctx.close();
  });

  describe("images d'avant transfert (CON-08)", () => {
    let cameraId: string;
    let formerId: string;
    let transferId: string;
    let protectionId: string;
    let formerFolderId: string;
    const transferredAt = new Date(Date.now() - 31 * DAY);
    const key = (name: string) => `e2e-purges/${tag}/${name}.jpg`;

    beforeAll(async () => {
      const former = await client("Ancien propriétaire");
      const current = await client("Nouveau propriétaire");
      formerId = former.id;
      const staff = await createUser(ctx.prisma, "ADMIN");
      const camera = await ctx.prisma.camera.create({
        data: {
          clientId: current.id,
          name: "Quai transféré",
          serialNumber: `SN-${uid()}`,
          manufacturer: "HIKVISION",
          status: "ACTIVE",
          captureIntervalSeconds: 60,
        },
      });
      cameraId = camera.id;
      const folder = (clientId: string, day: Date) =>
        ctx.prisma.dayFolder.create({
          data: {
            clientId,
            cameraId,
            day,
            imageCount: 0,
            currentUntil: new Date(day.getTime() + 7 * DAY),
            retentionEndsAt: new Date(day.getTime() + 97 * DAY),
          },
        });
      const formerFolder = await folder(formerId, new Date(transferredAt.getTime() - DAY));
      formerFolderId = formerFolder.id;
      const currentFolder = await folder(current.id, new Date(transferredAt.getTime() + DAY));
      const addImage = async (
        name: string,
        clientId: string,
        folderId: string,
        receivedAt: Date,
      ) => {
        await ctx.prisma.image.create({
          data: {
            clientId,
            cameraId,
            folderId,
            receivedAt,
            originalFilename: `${name}.jpg`,
            objectKey: key(name),
            thumbnailKey: name === "ancienne-1" ? key(`${name}-vignette`) : null,
            format: "JPEG",
            width: 1280,
            height: 720,
            sizeBytes: 100,
            sha256: `${tag}${name}`.padEnd(64, "0").slice(0, 64),
          },
        });
        for (const k of [key(name), ...(name === "ancienne-1" ? [key(`${name}-vignette`)] : [])]) {
          await storage.putObject(k, Buffer.from("jpeg"), "image/jpeg");
          keys.push(k);
        }
      };
      const before = (hours: number) => new Date(transferredAt.getTime() - hours * 3_600_000);
      await addImage("ancienne-1", formerId, formerFolder.id, before(5));
      await addImage("ancienne-2", formerId, formerFolder.id, before(4));
      await addImage("ancienne-protegee", formerId, formerFolder.id, before(2));
      await addImage(
        "nouveau-proprietaire",
        current.id,
        currentFolder.id,
        new Date(transferredAt.getTime() + 2 * DAY),
      );
      await ctx.prisma.dayFolder.update({
        where: { id: formerFolder.id },
        data: { imageCount: 3, totalBytes: 300n },
      });
      const protection = await ctx.prisma.evidenceProtection.create({
        data: {
          clientId: formerId,
          cameraId,
          periodStart: before(3),
          periodEnd: before(1),
          reason: "Incident à conserver",
          status: "ACTIVE",
        },
      });
      protectionId = protection.id;
      const transfer = await ctx.prisma.cameraOwnershipTransfer.create({
        data: {
          cameraId,
          fromClientId: formerId,
          toClientId: current.id,
          performedById: staff.id,
          transferredAt,
          oldImagesDeleteAt: new Date(transferredAt.getTime() + 30 * DAY),
        },
      });
      transferId = transfer.id;
    });

    it("supprime les images non protégées, garde la période protégée et l'image du nouveau propriétaire", async () => {
      const reports = await ctx.app.get(FormerImagesPurgeService).run();
      expect(reports.find((r) => r.transferId === transferId)).toEqual({
        transferId,
        outcome: "PARTIAL",
        imagesDeleted: 2,
        imagesProtected: 1,
      });
      expect(await exists(key("ancienne-1"))).toBe(false);
      expect(await exists(key("ancienne-1-vignette"))).toBe(false);
      expect(await exists(key("ancienne-2"))).toBe(false);
      expect(await exists(key("ancienne-protegee"))).toBe(true);
      expect(await exists(key("nouveau-proprietaire"))).toBe(true);
      const left = await ctx.prisma.image.findMany({
        where: { cameraId },
        select: { originalFilename: true },
      });
      expect(left.map((i) => i.originalFilename).sort()).toEqual([
        "ancienne-protegee.jpg",
        "nouveau-proprietaire.jpg",
      ]);
      const folder = await ctx.prisma.dayFolder.findUniqueOrThrow({
        where: { id: formerFolderId },
      });
      expect(folder).toMatchObject({ imageCount: 1, totalBytes: 100n, deletedAt: null });
      const transfer = await ctx.prisma.cameraOwnershipTransfer.findUniqueOrThrow({
        where: { id: transferId },
      });
      expect(transfer.oldImagesPurgedAt).toBeNull();
    });

    it("termine la purge une fois la protection levée et la trace dans l'audit", async () => {
      await ctx.prisma.evidenceProtection.update({
        where: { id: protectionId },
        data: { status: "LIFTED" },
      });
      const reports = await ctx.app.get(FormerImagesPurgeService).run();
      expect(reports.find((r) => r.transferId === transferId)).toMatchObject({
        outcome: "PURGED",
        imagesDeleted: 1,
        imagesProtected: 0,
      });
      expect(await exists(key("ancienne-protegee"))).toBe(false);
      expect(await exists(key("nouveau-proprietaire"))).toBe(true);
      const folder = await ctx.prisma.dayFolder.findUniqueOrThrow({
        where: { id: formerFolderId },
      });
      expect(folder.retentionStage).toBe("DELETED");
      expect(folder.deletedAt).not.toBeNull();
      const transfer = await ctx.prisma.cameraOwnershipTransfer.findUniqueOrThrow({
        where: { id: transferId },
      });
      expect(transfer.oldImagesPurgedAt).not.toBeNull();
      const audits = await ctx.prisma.auditLog.findMany({
        where: { action: "camera.former_images_purged", clientId: formerId },
      });
      expect(audits).toHaveLength(2);
      // Transfert soldé : un nouveau passage ne le reprend pas.
      const again = await ctx.app.get(FormerImagesPurgeService).run();
      expect(again.find((r) => r.transferId === transferId)).toBeUndefined();
    });
  });

  describe("quarantaine", () => {
    const prefix = `quarantine/e2e-${tag}/`;
    const quarantined = `${prefix}2026/12/01/refus.jpg`;

    beforeAll(async () => {
      await storage.putObject(quarantined, Buffer.from("refusé"), "image/jpeg");
      keys.push(quarantined);
      await ctx.prisma.receptionLog.create({
        data: {
          transferUsername: `cam-${tag}`,
          filename: "refus.jpg",
          outcome: "REJECTED_FORMAT",
          reason: "Format non accepté",
          quarantineKey: quarantined,
        },
      });
    });

    it("garde un fichier récent", async () => {
      const report = await ctx.app.get(QuarantinePurgeService).run(new Date(), prefix);
      expect(report.filesDeleted).toBe(0);
      expect(await exists(quarantined)).toBe(true);
    });

    it("supprime un fichier plus ancien que la durée réglée et garde la ligne du journal", async () => {
      const in31Days = new Date(Date.now() + 31 * DAY);
      const report = await ctx.app.get(QuarantinePurgeService).run(in31Days, prefix);
      expect(report).toEqual({ retentionDays: 30, filesDeleted: 1 });
      expect(await exists(quarantined)).toBe(false);
      const log = await ctx.prisma.receptionLog.findFirstOrThrow({
        where: { transferUsername: `cam-${tag}` },
      });
      expect(log.quarantineKey).toBeNull();
      expect(log.reason).toBe("Format non accepté");
    });
  });
});

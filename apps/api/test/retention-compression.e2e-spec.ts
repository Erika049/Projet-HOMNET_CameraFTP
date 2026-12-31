import { Client as MinioClient } from "minio";
import sharp from "sharp";
import type { RetentionStage } from "@prisma/client";
import { MinioService } from "../src/common/storage/minio.service";
import { RetentionCompressionService } from "../src/modules/retention/retention-compression.service";
import { createTestApp, type TestContext, uid, uniquePhone } from "./support/app";

const DAY = 86_400_000;

/** JPEG bruité haute qualité : la copie à 60 est nettement plus légère. */
async function heavyJpeg(): Promise<Buffer> {
  const width = 320;
  const height = 240;
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = (i * 2654435761) % 251;
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 98 })
    .toBuffer();
}

/** JPEG uni déjà très compressé : la copie n'est pas plus légère. */
function tinyJpeg(): Promise<Buffer> {
  return sharp({ create: { width: 16, height: 16, channels: 3, background: "#2563EB" } })
    .jpeg({ quality: 10 })
    .toBuffer();
}

/**
 * Compression des images anciennes (CON-03, PH-57) sur base et MinIO réels : remplacement de
 * l'original hors accès client, originaux gardés sous protection, pendant un export ou sans
 * gain, dossiers encore accessibles intacts, journal d'audit.
 */
describe("Compression des images anciennes (e2e)", () => {
  let ctx: TestContext;
  let storage: MinioService;
  let service: RetentionCompressionService;
  const tag = uid();
  const keys: string[] = [];
  const now = new Date();

  let clientId: string;
  let cameraId: string;

  async function exists(key: string): Promise<boolean> {
    return storage.getObjectBuffer(key).then(
      () => true,
      () => false,
    );
  }

  async function folder(stage: RetentionStage, age: number) {
    const day = new Date(Date.UTC(2026, 9, 1) + age * DAY);
    return ctx.prisma.dayFolder.create({
      data: {
        clientId,
        cameraId,
        day,
        retentionStage: stage,
        currentUntil: new Date(day.getTime() + 8 * DAY),
        retentionEndsAt: new Date(day.getTime() + 98 * DAY),
      },
    });
  }

  async function image(folderId: string, day: Date, name: string, body: Buffer, hour = 10) {
    const key = `e2e-compression/${tag}/${name}.jpg`;
    keys.push(key, key.replace(/\.jpg$/, ".compressed.jpg"));
    await storage.putObject(key, body, "image/jpeg");
    const receivedAt = new Date(day.getTime() + hour * 3_600_000);
    const created = await ctx.prisma.image.create({
      data: {
        clientId,
        cameraId,
        folderId,
        receivedAt,
        capturedAt: receivedAt,
        originalFilename: `${name}.jpg`,
        objectKey: key,
        format: "JPEG",
        width: 320,
        height: 240,
        sizeBytes: body.length,
        sha256: `${tag}${name}`.padEnd(64, "0").slice(0, 64),
      },
    });
    await ctx.prisma.dayFolder.update({
      where: { id: folderId },
      data: { imageCount: { increment: 1 }, totalBytes: { increment: BigInt(body.length) } },
    });
    return created;
  }

  const reload = (id: bigint) => ctx.prisma.image.findFirstOrThrow({ where: { id } });

  beforeAll(async () => {
    ctx = await createTestApp();
    storage = ctx.app.get(MinioService);
    service = ctx.app.get(RetentionCompressionService);
    const admin = new MinioClient({
      endPoint: process.env.MINIO_ENDPOINT ?? "localhost",
      port: Number(process.env.MINIO_PORT ?? 9000),
      useSSL: process.env.MINIO_USE_SSL === "true",
      accessKey: process.env.MINIO_ACCESS_KEY ?? "",
      secretKey: process.env.MINIO_SECRET_KEY ?? "",
    });
    const region = process.env.MINIO_REGION ?? "us-east-1";
    if (!(await admin.bucketExists(storage.bucket))) await admin.makeBucket(storage.bucket, region);

    const login = `compress-${uid()}`;
    const client = await ctx.prisma.client.create({
      data: {
        code: `CLI-${uid().toUpperCase()}`,
        login,
        name: "Compression",
        email: `${login}@example.cm`,
        phone: uniquePhone(),
        status: "ACTIVE",
        storagePrefix: `clients/${login}/`,
      },
    });
    clientId = client.id;
    const camera = await ctx.prisma.camera.create({
      data: {
        clientId,
        name: "Quai compression",
        serialNumber: `SN-${uid()}`,
        manufacturer: "HIKVISION",
        status: "ACTIVE",
      },
    });
    cameraId = camera.id;
  });

  afterAll(async () => {
    await storage.removeObjectsOrThrow(keys).catch(() => undefined);
    await ctx.close();
  });

  it("remplace l'original hors accès, garde les images protégées, sans gain ou encore accessibles", async () => {
    const old = await folder("END_OF_RETENTION", 0);
    const heavy = await image(old.id, old.day, "lourde", await heavyJpeg());
    const tiny = await image(old.id, old.day, "deja-compressee", await tinyJpeg(), 11);
    const guarded = await image(old.id, old.day, "protegee", await heavyJpeg(), 12);
    await ctx.prisma.evidenceProtection.create({
      data: {
        clientId,
        cameraId,
        periodStart: new Date(guarded.receivedAt.getTime() - 60_000),
        periodEnd: new Date(guarded.receivedAt.getTime() + 60_000),
        reason: "Incident e2e",
        status: "ACTIVE",
      },
    });
    const current = await folder("CURRENT", 1);
    const fresh = await image(current.id, current.day, "recente", await heavyJpeg());

    const result = await service.run(now, 60_000, { clientIds: [clientId] });
    expect(result.failed).toBe(0);

    const compressed = await reload(heavy.id);
    expect(compressed.objectKey).toBe(`e2e-compression/${tag}/lourde.compressed.jpg`);
    expect(compressed.compressedKey).toBe(compressed.objectKey);
    expect(compressed.sizeBytes).toBeLessThan(heavy.sizeBytes);
    expect(compressed.sha256).toBe(heavy.sha256);
    expect(await exists(heavy.objectKey)).toBe(false);
    const copy = await storage.getObjectBuffer(compressed.objectKey);
    expect(copy.length).toBe(compressed.sizeBytes);
    expect((await sharp(copy).metadata()).width).toBe(320);

    const unchanged = await reload(tiny.id);
    expect(unchanged.objectKey).toBe(tiny.objectKey);
    expect(unchanged.compressedKey).toBe(tiny.objectKey);
    expect(await exists(tiny.objectKey)).toBe(true);

    const kept = await reload(guarded.id);
    expect(kept.compressedKey).toBeNull();
    expect(await exists(guarded.objectKey)).toBe(true);

    expect((await reload(fresh.id)).compressedKey).toBeNull();

    const folderAfter = await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id: old.id } });
    expect(folderAfter.totalBytes).toBe(
      BigInt(compressed.sizeBytes + unchanged.sizeBytes + kept.sizeBytes),
    );
    // Une image reste protégée : le dossier n'est pas soldé et sera revu.
    expect(folderAfter.compressedAt).toBeNull();

    const audit = await ctx.prisma.auditLog.findFirstOrThrow({
      where: { action: "retention.folder_compressed", entityId: old.id },
    });
    // La qualité suit Paramètres → Conservation (60 par défaut, modifiée en parallèle par
    // settings.e2e) : seule sa présence est vérifiée ici.
    expect(typeof (audit.details as { quality: unknown }).quality).toBe("number");
    expect(audit.details).toMatchObject({
      compressed: 1,
      unchanged: 1,
      protected: 1,
      complete: false,
    });
  });

  it("reporte un dossier dont la période fait l'objet d'un export en cours", async () => {
    const graced = await folder("GRACE", 2);
    const pending = await image(graced.id, graced.day, "exportee", await heavyJpeg());
    const exportRequest = await ctx.prisma.exportRequest.create({
      data: {
        clientId,
        cameraId,
        periodStart: graced.day,
        periodEnd: new Date(graced.day.getTime() + DAY),
        status: "APPROVED",
      },
    });

    await service.run(now, 60_000, { clientIds: [clientId] });
    expect((await reload(pending.id)).compressedKey).toBeNull();
    expect(await exists(pending.objectKey)).toBe(true);

    await ctx.prisma.exportRequest.update({
      where: { id: exportRequest.id },
      data: { status: "READY" },
    });
    await service.run(now, 60_000, { clientIds: [clientId] });
    const after = await reload(pending.id);
    expect(after.compressedKey).toBe(after.objectKey);
    expect(after.objectKey.endsWith(".compressed.jpg")).toBe(true);
    const folderAfter = await ctx.prisma.dayFolder.findUniqueOrThrow({ where: { id: graced.id } });
    expect(folderAfter.compressedAt).not.toBeNull();
  });
});

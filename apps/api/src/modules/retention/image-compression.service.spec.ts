import sharp from "sharp";
import type { PrismaService } from "../../database/prisma.service";
import type { MinioService } from "../../common/storage/minio.service";
import type { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import type { AuditService } from "../audit/audit.service";
import { compressedObjectKey, ImageCompressionService } from "./image-compression.service";

const NOW = new Date("2026-12-15T12:00:00Z");
const RECEIVED_AT = new Date("2026-11-01T08:00:00Z");

async function jpegBuffer(width = 800, height = 600): Promise<Buffer> {
  // Image bruitée : une image unie se compressse trop bien et ne teste rien.
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 31 + 7) % 256;
  return sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 95 })
    .toBuffer();
}

function makeTarget(overrides: Record<string, unknown> = {}) {
  return {
    id: 42n,
    receivedAt: RECEIVED_AT,
    objectKey: "clients/client-1/cam/2026/11/01/photo.jpg",
    format: "JPEG" as const,
    sizeBytes: 100_000,
    ...overrides,
  };
}

function makeDeps(targets: unknown[], objectBuffer: Buffer) {
  const prisma = {
    image: {
      findMany: jest.fn().mockResolvedValue(targets),
      update: jest.fn().mockResolvedValue({}),
    },
  };
  const minio = {
    getObjectBuffer: jest.fn().mockResolvedValue(objectBuffer),
    putObject: jest.fn().mockResolvedValue(undefined),
  };
  const settings = {
    getBoolean: jest.fn().mockResolvedValue(true),
    getNumber: jest.fn().mockImplementation((_key: string, fallback: number) =>
      Promise.resolve(fallback),
    ),
  };
  const audit = { recordSafely: jest.fn().mockResolvedValue(undefined) };
  return { prisma, minio, settings, audit };
}

describe("ImageCompressionService", () => {
  it("ne fait rien quand la compression est désactivée", async () => {
    const deps = makeDeps([makeTarget()], await jpegBuffer());
    deps.settings.getBoolean.mockResolvedValue(false);
    const service = new ImageCompressionService(
      deps.prisma as unknown as PrismaService,
      deps.minio as unknown as MinioService,
      deps.settings as unknown as PlatformSettingsService,
      deps.audit as unknown as AuditService,
    );

    const result = await service.run(NOW);

    expect(result).toBeNull();
    expect(deps.prisma.image.findMany).not.toHaveBeenCalled();
  });

  it("produit une version compressée et renseigne compressedKey", async () => {
    const original = await jpegBuffer();
    const deps = makeDeps(
      [makeTarget({ sizeBytes: original.length })],
      original,
    );
    const service = new ImageCompressionService(
      deps.prisma as unknown as PrismaService,
      deps.minio as unknown as MinioService,
      deps.settings as unknown as PlatformSettingsService,
      deps.audit as unknown as AuditService,
    );

    const result = await service.run(NOW);

    expect(result?.compressed).toBe(1);
    expect(deps.minio.putObject).toHaveBeenCalledWith(
      "clients/client-1/cam/2026/11/01/photo.c.jpg",
      expect.any(Buffer),
      "image/jpeg",
    );
    expect(deps.prisma.image.update).toHaveBeenCalledWith({
      where: { id_receivedAt: { id: 42n, receivedAt: RECEIVED_AT } },
      data: {
        compressedAt: NOW,
        compressedKey: "clients/client-1/cam/2026/11/01/photo.c.jpg",
      },
    });
    expect(deps.audit.recordSafely).toHaveBeenCalledWith(
      expect.objectContaining({ action: "retention.compression.run" }),
    );
  });

  it("marque l'image sans stocker de dérivé quand la compression ne gagne rien", async () => {
    // Un JPEG déjà minimal : la ré-encodage ne réduit pas la taille.
    const tiny = await sharp({
      create: { width: 4, height: 4, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .jpeg({ quality: 10 })
      .toBuffer();
    const deps = makeDeps([makeTarget({ sizeBytes: tiny.length })], tiny);
    const service = new ImageCompressionService(
      deps.prisma as unknown as PrismaService,
      deps.minio as unknown as MinioService,
      deps.settings as unknown as PlatformSettingsService,
      deps.audit as unknown as AuditService,
    );

    const result = await service.run(NOW);

    expect(deps.minio.putObject).not.toHaveBeenCalled();
    expect(deps.prisma.image.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { compressedAt: NOW, compressedKey: null },
      }),
    );
    // L'original n'est jamais supprimé ni remplacé.
    expect(result?.alreadyOptimal).toBe(1);
  });

  it("isole les erreurs : une image en échec ne bloque pas le lot", async () => {
    const good = await jpegBuffer();
    const deps = makeDeps(
      [makeTarget({ id: 1n }), makeTarget({ id: 2n, objectKey: "clients/x/bad.png", format: "PNG" })],
      good,
    );
    deps.minio.getObjectBuffer
      .mockResolvedValueOnce(good)
      .mockRejectedValueOnce(new Error("MinIO indisponible"));
    const service = new ImageCompressionService(
      deps.prisma as unknown as PrismaService,
      deps.minio as unknown as MinioService,
      deps.settings as unknown as PlatformSettingsService,
      deps.audit as unknown as AuditService,
    );

    const result = await service.run(NOW);

    expect(result?.errors).toBe(1);
    expect(result?.compressed).toBe(1);
  });

  it("ne cible que les images anciennes non encore traitées", async () => {
    const deps = makeDeps([], await jpegBuffer());
    const service = new ImageCompressionService(
      deps.prisma as unknown as PrismaService,
      deps.minio as unknown as MinioService,
      deps.settings as unknown as PlatformSettingsService,
      deps.audit as unknown as AuditService,
    );

    await service.run(NOW);

    const where = deps.prisma.image.findMany.mock.calls[0][0].where;
    expect(where.status).toBe("AVAILABLE");
    expect(where.compressedAt).toBeNull();
    expect(where.receivedAt.lt.getTime()).toBeLessThan(NOW.getTime() - 6 * 86_400_000);
  });
});

describe("compressedObjectKey", () => {
  it("dérive la clé à côté de l'originale avec la bonne extension", () => {
    expect(compressedObjectKey("clients/c/2026/01/01/a.jpg", "image/jpeg")).toBe(
      "clients/c/2026/01/01/a.c.jpg",
    );
    expect(compressedObjectKey("clients/c/a.png", "image/png")).toBe("clients/c/a.c.png");
    expect(compressedObjectKey("clients/c/a.webp", "image/webp")).toBe("clients/c/a.c.webp");
    expect(compressedObjectKey("clients/c/a.bmp", "image/jpeg")).toBe("clients/c/a.c.jpg");
    expect(compressedObjectKey("clients/c/noext", "image/jpeg")).toBe("clients/c/noext.c.jpg");
  });
});

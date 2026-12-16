import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import {
  captureDateFromFilename,
  detectFormat,
  exifDateTimeOriginal,
  inspectImage,
  plausibleCaptureDate,
} from "./image-inspection";

const pixels = { width: 32, height: 24, channels: 3 as const, background: "#2563EB" };
const make = (format: "jpeg" | "png" | "webp") => sharp({ create: pixels })[format]().toBuffer();

/** BMP 24 bits non compressé, construit à la main (sharp ne sait pas l'écrire). */
function bmp(width: number, height: number): Buffer {
  const rowBytes = Math.ceil((width * 24) / 32) * 4;
  const size = 54 + rowBytes * height;
  const data = Buffer.alloc(size);
  data.write("BM", 0, "ascii");
  data.writeUInt32LE(size, 2);
  data.writeUInt32LE(54, 10);
  data.writeUInt32LE(40, 14);
  data.writeInt32LE(width, 18);
  data.writeInt32LE(height, 22);
  data.writeUInt16LE(1, 26);
  data.writeUInt16LE(24, 28);
  return data;
}

describe("detectFormat", () => {
  it("reconnaît le format par la signature, pas par l'extension", async () => {
    assert.equal(detectFormat(await make("jpeg")), "JPEG");
    assert.equal(detectFormat(await make("png")), "PNG");
    assert.equal(detectFormat(await make("webp")), "WEBP");
    assert.equal(detectFormat(bmp(2, 2)), "BMP");
    assert.equal(detectFormat(Buffer.from("GIF89a……")), null);
    assert.equal(detectFormat(Buffer.from("%PDF-1.7")), null);
  });
});

describe("inspectImage", () => {
  it("accepte des images complètes et relève leurs dimensions", async () => {
    for (const format of ["jpeg", "png", "webp"] as const) {
      const result = await inspectImage(await make(format));
      assert.deepEqual(result, {
        ok: true,
        format: format.toUpperCase(),
        width: 32,
        height: 24,
        exifTakenAt: null,
      });
    }
    assert.deepEqual(await inspectImage(bmp(5, 3)), {
      ok: true,
      format: "BMP",
      width: 5,
      height: 3,
      exifTakenAt: null,
    });
  });

  it("refuse une image tronquée (dépôt incomplet) ou illisible", async () => {
    const big = await sharp({ create: { ...pixels, width: 640, height: 480 } })
      .jpeg()
      .toBuffer();
    const truncated = await inspectImage(big.subarray(0, Math.floor(big.length / 2)));
    assert.equal(truncated.ok, false);
    assert.equal(!truncated.ok && truncated.reason, "UNREADABLE");

    const png = await make("png");
    assert.equal((await inspectImage(png.subarray(0, 40))).ok, false);
    assert.equal((await inspectImage(bmp(10, 10).subarray(0, 100))).ok, false);
  });

  it("classe un fichier non image comme format non reconnu", async () => {
    const result = await inspectImage(Buffer.from("ceci n'est pas une image"));
    assert.equal(!result.ok && result.reason, "UNKNOWN_FORMAT");
  });

  it("lit la date de prise de vue EXIF (heure locale de la caméra, GMT+1)", async () => {
    const withExif = await sharp({ create: pixels })
      .jpeg()
      .withExif({ IFD0: { Make: "HIKVISION" }, IFD2: { DateTimeOriginal: "2026:12:16 10:15:30" } })
      .toBuffer();
    const result = await inspectImage(withExif);
    assert.equal(result.ok && result.exifTakenAt?.toISOString(), "2026-12-16T09:15:30.000Z");
  });
});

describe("dates de prise de vue", () => {
  it("lit le nom de fichier Hikvision (heure de Douala)", () => {
    assert.equal(
      captureDateFromFilename("192.168.1.177_01_20261215233450409_TIMING.jpg")?.toISOString(),
      "2026-12-15T22:34:50.409Z",
    );
    assert.equal(captureDateFromFilename("photo.jpg"), null);
    assert.equal(captureDateFromFilename("1.2.3.4_01_20260231101010000_TIMING.jpg"), null);
  });

  it("écarte une horloge non réglée (1970) ou en avance de plus d'un jour", () => {
    const receivedAt = new Date("2026-12-16T10:00:00.000Z");
    const from1970 = captureDateFromFilename("192.168.1.177_01_19700101010203000_TIMING.jpg");
    const exif = new Date("2026-12-16T09:59:00.000Z");
    assert.equal(plausibleCaptureDate([null, from1970], receivedAt), null);
    assert.equal(plausibleCaptureDate([new Date("2027-01-01T00:00:00Z")], receivedAt), null);
    assert.equal(plausibleCaptureDate([exif, from1970], receivedAt), exif);
    assert.equal(plausibleCaptureDate([from1970, exif], receivedAt), exif);
  });

  it("ignore un bloc EXIF mal formé", () => {
    assert.equal(exifDateTimeOriginal(Buffer.from("Exif\0\0XX")), null);
  });
});

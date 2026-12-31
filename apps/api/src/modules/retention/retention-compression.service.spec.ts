import sharp from "sharp";
import { compressedKeyFor, compressToJpeg } from "./retention-compression.service";

/** Image bruitée (peu compressible) au format demandé, à haute qualité. */
async function noisyImage(format: "jpeg" | "png", width = 320, height = 240): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i += 1) pixels[i] = (i * 2654435761) % 251;
  const image = sharp(pixels, { raw: { width, height, channels: 3 } }).withExif({
    IFD0: { Make: "Hikvision", DateTime: "2026:12:01 10:00:00" },
  });
  return format === "jpeg" ? image.jpeg({ quality: 98 }).toBuffer() : image.png().toBuffer();
}

describe("compressedKeyFor", () => {
  it("remplace l'extension par .compressed.jpg dans le même dossier", () => {
    expect(compressedKeyFor("clients/acme/cam/2026/12/01/cam_0001.png")).toBe(
      "clients/acme/cam/2026/12/01/cam_0001.compressed.jpg",
    );
    expect(compressedKeyFor("clients/acme/cam/2026/12/01/sans-extension")).toBe(
      "clients/acme/cam/2026/12/01/sans-extension.compressed.jpg",
    );
  });
});

describe("compressToJpeg (CON-03)", () => {
  it("produit un JPEG plus léger, de même résolution, EXIF conservé", async () => {
    const original = await noisyImage("jpeg");
    const copy = await compressToJpeg(original, 60);
    const meta = await sharp(copy).metadata();

    expect(copy.length).toBeLessThan(original.length);
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(240);
    expect(meta.exif?.toString("latin1")).toContain("Hikvision");
  });

  it("convertit un PNG en JPEG", async () => {
    const copy = await compressToJpeg(await noisyImage("png"), 60);
    expect((await sharp(copy).metadata()).format).toBe("jpeg");
  });

  it("refuse un fichier qui n'est pas une image", async () => {
    await expect(compressToJpeg(Buffer.from("pas une image"), 60)).rejects.toThrow();
  });
});

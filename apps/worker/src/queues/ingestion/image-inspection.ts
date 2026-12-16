import sharp from "sharp";

export type DetectedFormat = "JPEG" | "PNG" | "BMP" | "WEBP";

export type ImageInspection =
  | { ok: true; format: DetectedFormat; width: number; height: number; exifTakenAt: Date | null }
  | { ok: false; reason: "UNKNOWN_FORMAT" | "UNREADABLE"; detail: string };

/** Format réel d'après les premiers octets (signature), jamais d'après l'extension. */
export function detectFormat(data: Buffer): DetectedFormat | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "JPEG";
  if (
    data.length >= 8 &&
    data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "PNG";
  }
  if (
    data.length >= 12 &&
    data.toString("ascii", 0, 4) === "RIFF" &&
    data.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "WEBP";
  }
  if (data.length >= 2 && data.toString("ascii", 0, 2) === "BM") return "BMP";
  return null;
}

/**
 * Vérifie que le fichier est une image exploitable et complète : l'image est entièrement
 * décodée (un fichier tronqué est refusé), puis ses dimensions et sa date de prise de vue EXIF
 * sont relevées. Le BMP, que sharp ne décode pas, est contrôlé par son en-tête.
 */
export async function inspectImage(data: Buffer): Promise<ImageInspection> {
  const format = detectFormat(data);
  if (!format) {
    return {
      ok: false,
      reason: "UNKNOWN_FORMAT",
      detail: "Format non reconnu (ni JPEG, PNG, BMP ou WebP).",
    };
  }
  if (format === "BMP") return inspectBmp(data);

  try {
    const image = sharp(data, { failOn: "truncated" });
    const metadata = await image.metadata();
    await image.stats(); // décodage complet : détecte les fichiers tronqués ou corrompus
    if (!metadata.width || !metadata.height) {
      return { ok: false, reason: "UNREADABLE", detail: "Dimensions de l'image absentes." };
    }
    return {
      ok: true,
      format,
      width: metadata.width,
      height: metadata.height,
      exifTakenAt: metadata.exif ? exifDateTimeOriginal(metadata.exif) : null,
    };
  } catch {
    return { ok: false, reason: "UNREADABLE", detail: "Image incomplète ou illisible." };
  }
}

function inspectBmp(data: Buffer): ImageInspection {
  const unreadable = (detail: string): ImageInspection => ({
    ok: false,
    reason: "UNREADABLE",
    detail,
  });
  if (data.length < 26) return unreadable("En-tête BMP incomplet.");
  const declaredSize = data.readUInt32LE(2);
  const pixelOffset = data.readUInt32LE(10);
  const headerSize = data.readUInt32LE(14);
  if (headerSize < 40 || data.length < 14 + headerSize)
    return unreadable("En-tête BMP non pris en charge.");
  const width = data.readInt32LE(18);
  const height = Math.abs(data.readInt32LE(22));
  const bitsPerPixel = data.readUInt16LE(28);
  const compression = data.readUInt32LE(30);
  if (width <= 0 || height <= 0) return unreadable("Dimensions BMP invalides.");
  if (declaredSize !== 0 && declaredSize > data.length) return unreadable("Image BMP incomplète.");
  if (compression === 0 && [1, 4, 8, 16, 24, 32].includes(bitsPerPixel)) {
    const rowBytes = Math.ceil((width * bitsPerPixel) / 32) * 4;
    if (pixelOffset + rowBytes * height > data.length) return unreadable("Image BMP incomplète.");
  } else if (pixelOffset >= data.length) {
    return unreadable("Image BMP incomplète.");
  }
  return { ok: true, format: "BMP", width, height, exifTakenAt: null };
}

/** Fuseau des caméras (réglées en GMT+01:00, heure de Douala, sans heure d'été). */
const CAMERA_UTC_OFFSET_MINUTES = 60;

function localToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond = 0,
): Date | null {
  const ms =
    Date.UTC(year, month - 1, day, hour, minute, second, millisecond) -
    CAMERA_UTC_OFFSET_MINUTES * 60_000;
  const check = new Date(ms + CAMERA_UTC_OFFSET_MINUTES * 60_000);
  // Rejette les dates impossibles (31 février…), que Date.UTC décalerait silencieusement.
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  ) {
    return null;
  }
  return new Date(ms);
}

/**
 * Date de prise de vue écrite par Hikvision dans le nom du fichier :
 * `<IP>_<canal>_<AAAAMMJJHHMMSSmmm>_<type>.jpg`, à l'heure locale de la caméra.
 */
export function captureDateFromFilename(filename: string): Date | null {
  const match = /_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{3})_[A-Za-z]+\.\w+$/.exec(filename);
  if (!match) return null;
  const [y, mo, d, h, mi, s, ms] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return localToUtc(y, mo, d, h, mi, s, ms);
}

/**
 * Date de prise de vue retenue, si elle est disponible et plausible : EXIF d'abord, puis nom
 * de fichier Hikvision. Une horloge de caméra non réglée (1970) ou en avance de plus d'un jour
 * sur la réception rend la date non fiable : elle n'est alors pas conservée.
 */
export function plausibleCaptureDate(candidates: (Date | null)[], receivedAt: Date): Date | null {
  const earliest = Date.UTC(2000, 0, 1);
  const latest = receivedAt.getTime() + 24 * 60 * 60 * 1_000;
  for (const candidate of candidates) {
    if (candidate && candidate.getTime() >= earliest && candidate.getTime() <= latest) {
      return candidate;
    }
  }
  return null;
}

const EXIF_IFD_POINTER = 0x8769;
const DATE_TIME_ORIGINAL = 0x9003;
const ASCII = 2;

/**
 * Lit DateTimeOriginal (« AAAA:MM:JJ HH:MM:SS », heure locale de la caméra) dans le bloc EXIF
 * renvoyé par sharp. Retourne null si absent ou mal formé.
 */
export function exifDateTimeOriginal(exif: Buffer): Date | null {
  try {
    const start = exif.toString("ascii", 0, 6) === "Exif\0\0" ? 6 : 0;
    const tiff = exif.subarray(start);
    const order = tiff.toString("ascii", 0, 2);
    if (order !== "II" && order !== "MM") return null;
    const little = order === "II";
    const u16 = (o: number) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
    const u32 = (o: number) => (little ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
    const findEntry = (ifd: number, tag: number): number | null => {
      const count = u16(ifd);
      for (let i = 0; i < count; i += 1) {
        const entry = ifd + 2 + i * 12;
        if (u16(entry) === tag) return entry;
      }
      return null;
    };

    const pointer = findEntry(u32(4), EXIF_IFD_POINTER);
    if (pointer === null) return null;
    const entry = findEntry(u32(pointer + 8), DATE_TIME_ORIGINAL);
    if (entry === null || u16(entry + 2) !== ASCII || u32(entry + 4) < 19) return null;
    const value = tiff.toString("ascii", u32(entry + 8), u32(entry + 8) + 19);
    const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const [y, mo, d, h, mi, s] = match.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    return localToUtc(y, mo, d, h, mi, s);
  } catch {
    return null;
  }
}

import { mockCameras } from "./mock-data";
import type { ImagePage, ImageQuery, PortalImage } from "./types";

const DAY_MS = 86_400_000;
const IMAGE_INTERVAL_MS = 3_000;
const RETENTION_DAYS = 37;

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function hashString(value: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function imagesForCamera(camera: (typeof mockCameras)[number], cameraIndex: number): PortalImage[] {
  if (!camera.hasImages) return [];

  const now = new Date();
  const images: PortalImage[] = [];

  for (let dayOffset = 0; dayOffset < 30; dayOffset += 1) {
    const dayStart = startOfDay(addDays(now, -dayOffset));
    let count: number;

    if (dayOffset === 0) {
      count = camera.status === "offline" ? 16 : 96;
    } else if (dayOffset === 1) {
      count = camera.status === "offline" ? 24 : 60;
    } else if (dayOffset <= 6) {
      count = camera.status === "offline" ? 12 : 30;
    } else {
      count = camera.status === "offline" ? 4 : 8;
    }

    const endTime =
      dayOffset === 0
        ? camera.status === "offline"
          ? new Date(now.getTime() - (2 * 3600 + 14 * 60) * 1000)
          : new Date(now.getTime() - 2_000 - cameraIndex * 1_000)
        : new Date(dayStart.getTime() + (14 * 3600 + 30 * 60) * 1000);

    for (let index = 0; index < count; index += 1) {
      const captured = new Date(endTime.getTime() - index * IMAGE_INTERVAL_MS);
      if (captured.getTime() < dayStart.getTime()) break;
      if (cameraIndex === 1 && dayOffset === 2 && index >= 8 && index < 18) continue;

      const seed = hashString(`${camera.id}:${captured.getTime()}:${index}`);
      const receivedAt = new Date(captured.getTime() + 800 + (seed % 1_500));
      const availableUntil = new Date(captured.getTime() + RETENTION_DAYS * DAY_MS);

      images.push({
        id: `${camera.id}-${captured.getTime()}`,
        cameraId: camera.id,
        cameraName: camera.name,
        capturedAt: captured.toISOString(),
        receivedAt: receivedAt.toISOString(),
        format: "JPEG",
        width: 1280,
        height: 720,
        sizeBytes: 120_000 + (seed % 80_000),
        availableUntil: availableUntil.toISOString(),
      });
    }
  }

  return images;
}

export const mockImages: PortalImage[] = mockCameras
  .flatMap((camera, index) => imagesForCamera(camera, index))
  .sort(
    (left, right) => new Date(right.capturedAt).getTime() - new Date(left.capturedAt).getTime(),
  );

export function queryMockImages(query: ImageQuery = {}): ImagePage {
  const page = Math.max(1, Number(query.page ?? 1));
  const pageSize = Math.min(96, Math.max(1, Number(query.pageSize ?? 24)));
  const from = query.from ? new Date(query.from).getTime() : null;
  const to = query.to ? new Date(query.to).getTime() : null;

  const filtered = mockImages.filter((image) => {
    if (query.cameraId && image.cameraId !== query.cameraId) return false;
    const capturedAt = new Date(image.capturedAt).getTime();
    if (from !== null && capturedAt < from) return false;
    if (to !== null && capturedAt > to) return false;
    return true;
  });

  const order = query.order ?? "desc";
  if (order === "asc") {
    filtered.sort(
      (left, right) => new Date(left.capturedAt).getTime() - new Date(right.capturedAt).getTime(),
    );
  }

  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    pageSize,
    latestCapturedAt:
      order === "asc"
        ? (filtered[filtered.length - 1]?.capturedAt ?? null)
        : (filtered[0]?.capturedAt ?? null),
    earliestCapturedAt:
      order === "asc"
        ? (filtered[0]?.capturedAt ?? null)
        : (filtered[filtered.length - 1]?.capturedAt ?? null),
    unavailableDays: [],
  };
}

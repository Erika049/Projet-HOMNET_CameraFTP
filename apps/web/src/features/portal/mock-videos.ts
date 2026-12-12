import { ApiError } from "../../lib/api/client";
import { mockCameras, mockOffer } from "./mock-data";
import { mockImages } from "./mock-images";
import type {
  CreateVideoInput,
  VideoMissingRange,
  VideoPreview,
  VideoPreviewQuery,
  VideoRequest,
} from "./types";

const DAY_MS = 86_400_000;
const ENTRÉE_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e01";
const GRUE_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e02";
const BASSA_ID = "6f1c2a10-0f4a-4d1e-8b37-1a2b3c4d5e03";

function cameraName(cameraId: string): string {
  return mockCameras.find((camera) => camera.id === cameraId)?.name ?? "Caméra inconnue";
}

function dayAt(daysAgo: number, hours: number, minutes = 0): Date {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hours, minutes, 0, 0);
  return date;
}

function period(from: Date, to: Date) {
  return { from: from.toISOString(), to: to.toISOString() };
}

const grueYesterday = period(dayAt(1, 7), dayAt(1, 18));

export const mockVideos: VideoRequest[] = [
  {
    id: "video-001",
    name: "Coulage dalle niveau 3",
    cameraId: GRUE_ID,
    cameraName: cameraName(GRUE_ID),
    ...period(dayAt(0, 7), dayAt(0, 18)),
    cadence: 15,
    status: "en_cours",
    createdAt: dayAt(0, 6, 55).toISOString(),
    imageCount: 0,
    durationSeconds: 0,
    progressPercent: 62,
    sizeBytes: null,
    videoUrl: null,
    warning: null,
  },
  {
    id: "video-002",
    name: "Grue – hier",
    cameraId: GRUE_ID,
    cameraName: cameraName(GRUE_ID),
    ...grueYesterday,
    cadence: 15,
    status: "terminee",
    createdAt: dayAt(1, 18, 20).toISOString(),
    imageCount: 13_120,
    durationSeconds: 875,
    progressPercent: 100,
    sizeBytes: 182 * 1024 ** 2,
    videoUrl: "/demo-timelapse.mp4",
    warning: null,
  },
  {
    id: "video-003",
    name: "Semaine 47 – Entrée",
    cameraId: ENTRÉE_ID,
    cameraName: cameraName(ENTRÉE_ID),
    ...period(dayAt(7, 7), dayAt(7, 18)),
    cadence: 25,
    status: "terminee_avec_avertissement",
    createdAt: dayAt(7, 18, 40).toISOString(),
    imageCount: 9_050,
    durationSeconds: 362,
    progressPercent: 100,
    sizeBytes: 96 * 1024 ** 2,
    videoUrl: "/demo-timelapse.mp4",
    warning: "12 images manquantes sur la période.",
  },
  {
    id: "video-004",
    name: "Livraison ferraillage",
    cameraId: ENTRÉE_ID,
    cameraName: cameraName(ENTRÉE_ID),
    ...period(dayAt(3, 9), dayAt(3, 12)),
    cadence: 10,
    status: "terminee",
    createdAt: dayAt(3, 12, 15).toISOString(),
    imageCount: 2_160,
    durationSeconds: 216,
    progressPercent: 100,
    sizeBytes: 41 * 1024 ** 2,
    videoUrl: "/demo-timelapse.mp4",
    warning: null,
  },
  {
    id: "video-005",
    name: "Entrepôt – nuit du 25",
    cameraId: BASSA_ID,
    cameraName: cameraName(BASSA_ID),
    ...period(dayAt(5, 20), dayAt(4, 6)),
    cadence: 5,
    status: "echec",
    createdAt: dayAt(5, 6, 10).toISOString(),
    imageCount: 0,
    durationSeconds: 0,
    progressPercent: 0,
    sizeBytes: null,
    videoUrl: null,
    warning: "Aucune image disponible sur cette période.",
  },
  {
    id: "video-006",
    name: "Entrée – matin",
    cameraId: ENTRÉE_ID,
    cameraName: cameraName(ENTRÉE_ID),
    ...period(dayAt(1, 7), dayAt(1, 9)),
    cadence: 15,
    status: "terminee",
    createdAt: dayAt(1, 9, 20).toISOString(),
    imageCount: 1_800,
    durationSeconds: 120,
    progressPercent: 100,
    sizeBytes: 30 * 1024 ** 2,
    videoUrl: "/demo-timelapse.mp4",
    warning: null,
  },
  {
    id: "video-007",
    name: "Grue – semaine",
    cameraId: GRUE_ID,
    cameraName: cameraName(GRUE_ID),
    ...period(dayAt(10, 7), dayAt(10, 18)),
    cadence: 15,
    status: "terminee",
    createdAt: dayAt(10, 18, 30).toISOString(),
    imageCount: 13_500,
    durationSeconds: 900,
    progressPercent: 100,
    sizeBytes: 190 * 1024 ** 2,
    videoUrl: "/demo-timelapse.mp4",
    warning: null,
  },
];

function availableImages(cameraId: string, from: number, to: number) {
  return mockImages.filter((image) => {
    if (image.cameraId !== cameraId) return false;
    const capturedAt = new Date(image.capturedAt).getTime();
    return capturedAt >= from && capturedAt <= to;
  });
}

function missingRanges(cameraId: string, from: number, to: number): VideoMissingRange[] {
  const camera = mockCameras.find((item) => item.id === cameraId);
  const threshold = (camera?.frequencySeconds ?? 3) * 3_000;
  const images = availableImages(cameraId, from, to).sort(
    (left, right) => new Date(left.capturedAt).getTime() - new Date(right.capturedAt).getTime(),
  );
  const ranges: VideoMissingRange[] = [];

  for (let index = 1; index < images.length; index += 1) {
    const previous = images[index - 1];
    const current = images[index];
    if (!previous || !current) continue;
    const gap = new Date(current.capturedAt).getTime() - new Date(previous.capturedAt).getTime();
    if (gap > threshold) {
      ranges.push({ from: previous.capturedAt, to: current.capturedAt });
      if (ranges.length >= 5) break;
    }
  }

  return ranges;
}

function existingVideoFor(cameraId: string, from: string, to: string): VideoRequest | null {
  return (
    mockVideos.find(
      (video) =>
        video.cameraId === cameraId &&
        video.from === from &&
        video.to === to &&
        video.status !== "echec" &&
        video.status !== "annulee",
    ) ?? null
  );
}

export function buildMockVideoPreview(query: VideoPreviewQuery): VideoPreview {
  const from = new Date(query.from).getTime();
  const to = new Date(query.to).getTime();
  const valid = Number.isFinite(from) && Number.isFinite(to) && to > from;
  const images = valid ? availableImages(query.cameraId, from, to) : [];

  return {
    imageCount: images.length,
    estimatedDurationSeconds: Math.round(images.length / query.cadence),
    missingRanges: valid ? missingRanges(query.cameraId, from, to) : [],
    existingVideo: existingVideoFor(query.cameraId, query.from, query.to),
  };
}

export function createMockVideoRequest(input: CreateVideoInput): VideoRequest {
  const camera = mockCameras.find((item) => item.id === input.cameraId);
  if (!camera) {
    throw new ApiError(404, "CAMERA_NOT_FOUND", "Cette caméra est introuvable.");
  }

  const from = new Date(input.from);
  const to = new Date(input.to);
  if (
    Number.isNaN(from.getTime()) ||
    Number.isNaN(to.getTime()) ||
    to.getTime() <= from.getTime()
  ) {
    throw new ApiError(
      422,
      "INVALID_PERIOD",
      "L'heure de fin doit être postérieure à l'heure de début.",
    );
  }
  if (to.getTime() - from.getTime() > DAY_MS) {
    throw new ApiError(
      422,
      "PERIOD_TOO_LONG",
      "La période demandée ne peut pas dépasser 24 heures.",
    );
  }

  const retentionDays = mockOffer.retentionStandardDays + mockOffer.retentionExtraDays;
  const retentionStart = new Date(Date.now() - retentionDays * DAY_MS);
  retentionStart.setHours(0, 0, 0, 0);
  if (from.getTime() < retentionStart.getTime()) {
    throw new ApiError(
      422,
      "PERIOD_UNAVAILABLE",
      "La période demandée n'est plus conservée pour votre offre.",
    );
  }

  const images = availableImages(camera.id, from.getTime(), to.getTime());
  if (images.length === 0) {
    throw new ApiError(
      422,
      "NO_IMAGES",
      "Aucune image n'est disponible sur cette période. Choisissez une autre plage horaire.",
    );
  }

  const existing = existingVideoFor(camera.id, input.from, input.to);
  if (existing && !input.regenerate) {
    throw new ApiError(
      409,
      "VIDEO_ALREADY_EXISTS",
      "Une vidéo existe déjà pour cette caméra et cette période.",
      { videoId: existing.id },
    );
  }

  const activeGenerations = mockVideos.filter(
    (video) => video.status === "en_attente" || video.status === "en_cours",
  ).length;
  if (
    mockOffer.concurrentGenerations !== null &&
    activeGenerations >= mockOffer.concurrentGenerations
  ) {
    throw new ApiError(
      409,
      "TOO_MANY_GENERATIONS",
      "Le nombre maximum de générations simultanées est atteint. Réessayez lorsqu'une génération sera terminée.",
    );
  }

  if (mockOffer.maxVideos !== null && mockVideos.length >= mockOffer.maxVideos) {
    throw new ApiError(
      409,
      "VIDEO_QUOTA_REACHED",
      "Vous avez atteint le nombre maximal de vidéos autorisées par votre offre.",
    );
  }

  const ranges = missingRanges(camera.id, from.getTime(), to.getTime());
  const request: VideoRequest = {
    id: `video-${Date.now()}`,
    name: input.name.trim() || `Timelapse ${camera.name}`,
    cameraId: camera.id,
    cameraName: camera.name,
    from: from.toISOString(),
    to: to.toISOString(),
    cadence: input.cadence,
    status: "en_attente",
    createdAt: new Date().toISOString(),
    imageCount: images.length,
    durationSeconds: Math.round(images.length / input.cadence),
    progressPercent: 0,
    sizeBytes: null,
    videoUrl: null,
    warning:
      ranges.length > 0
        ? `${ranges.length} lacune${ranges.length > 1 ? "s" : ""} d'images détectée${
            ranges.length > 1 ? "s" : ""
          }.`
        : null,
  };

  mockVideos.unshift(request);
  return { ...request };
}

export function advanceMockVideoGenerations(): void {
  for (const video of mockVideos) {
    const simulated = /^video-\d{13,}$/.test(video.id);
    if (!simulated) continue;
    if (video.status !== "en_attente" && video.status !== "en_cours") continue;

    video.status = video.warning ? "terminee_avec_avertissement" : "terminee";
    video.progressPercent = 100;
    video.sizeBytes = Math.max(1, Math.round(video.durationSeconds * 48_000));
    video.videoUrl = "/demo-timelapse.mp4";
  }
}

export function deleteMockVideo(id: string): void {
  const index = mockVideos.findIndex((video) => video.id === id);
  if (index === -1) {
    throw new ApiError(404, "VIDEO_NOT_FOUND", "Cette vidéo est introuvable.");
  }
  mockVideos.splice(index, 1);
}

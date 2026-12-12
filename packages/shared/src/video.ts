import { z } from "zod";

export const VIDEO_CADENCES = [5, 10, 15, 25] as const;
export type VideoCadence = (typeof VIDEO_CADENCES)[number];
export const DEFAULT_VIDEO_CADENCE: VideoCadence = 15;

export const VIDEO_STATUSES = [
  "en_attente",
  "en_cours",
  "terminee",
  "terminee_avec_avertissement",
  "echec",
  "annulee",
] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];

export const ACTIVE_VIDEO_STATUSES: readonly VideoStatus[] = ["en_attente", "en_cours"];
export const FINAL_VIDEO_STATUSES: readonly VideoStatus[] = [
  "terminee",
  "terminee_avec_avertissement",
  "echec",
  "annulee",
];

export const MAX_VIDEO_PERIOD_MS = 86_400_000;
export const TIMELAPSE_QUEUE = "timelapse";
export const TIMELAPSE_JOB_NAME = "generate";

export type TimelapseJobData = {
  requestId: string;
  clientId: string;
  cameraId: string;
  from: string;
  to: string;
  fps: VideoCadence;
};

export type VideoMissingRange = {
  from: string;
  to: string;
};

export type VideoPreviewItem = {
  id: string;
  name: string;
  cameraId: string;
  cameraName: string;
  from: string;
  to: string;
  cadence: VideoCadence;
  status: VideoStatus;
};

export type VideoItem = VideoPreviewItem & {
  createdAt: string;
  imageCount: number;
  durationSeconds: number;
  progressPercent: number;
  sizeBytes: number | null;
  videoUrl: string | null;
  warning: string | null;
};

export type VideoPreview = {
  imageCount: number;
  estimatedDurationSeconds: number;
  missingRanges: VideoMissingRange[];
  existingVideo: VideoPreviewItem | null;
};

export type DownloadLink = {
  url: string;
  fileName: string;
  expiresAt: string;
};

export const videoCadenceSchema = z.union([
  z.literal(5),
  z.literal(10),
  z.literal(15),
  z.literal(25),
]);

export const videoStatusSchema = z.enum(VIDEO_STATUSES);

const periodShape = {
  cameraId: z.uuid(),
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
};

function validatePeriod(value: { from: string; to: string }, context: z.RefinementCtx): void {
  const from = Date.parse(value.from);
  const to = Date.parse(value.to);

  if (!Number.isFinite(from) || !Number.isFinite(to)) {
    context.addIssue({
      code: "custom",
      path: ["from"],
      message: "La période est invalide.",
    });
    return;
  }

  if (to <= from) {
    context.addIssue({
      code: "custom",
      path: ["to"],
      message: "L'heure de fin doit être postérieure à l'heure de début.",
    });
    return;
  }

  if (to - from > MAX_VIDEO_PERIOD_MS) {
    context.addIssue({
      code: "custom",
      path: ["to"],
      message: "La période demandée ne peut pas dépasser 24 heures.",
    });
  }
}

export const videoPreviewQuerySchema = z
  .object({
    ...periodShape,
    cadence: videoCadenceSchema.default(DEFAULT_VIDEO_CADENCE),
  })
  .superRefine(validatePeriod);

export const createVideoRequestSchema = z
  .object({
    ...periodShape,
    cadence: videoCadenceSchema.default(DEFAULT_VIDEO_CADENCE),
    name: z.string().trim().min(1).max(80).optional(),
    regenerate: z.boolean().default(false),
  })
  .superRefine(validatePeriod);

export type VideoPreviewQuery = z.infer<typeof videoPreviewQuerySchema>;
export type CreateVideoRequestInput = z.infer<typeof createVideoRequestSchema>;

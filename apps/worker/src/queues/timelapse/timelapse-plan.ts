import type { VideoCadence, VideoMissingRange } from "@camera-ftp/shared";

const DEFAULT_CAPTURE_INTERVAL_SECONDS = 3;
const MAX_MISSING_RANGES = 5;

export type TimelapseFrame = {
  id: string;
  capturedAt: string;
  objectKey: string;
  sizeBytes?: number;
};

export type TimelapseWarning = "NO_IMAGES" | "MISSING_IMAGES";

export type TimelapsePlan = {
  frames: TimelapseFrame[];
  frameCount: number;
  durationSeconds: number;
  missingRanges: VideoMissingRange[];
  warnings: TimelapseWarning[];
};

export function buildTimelapsePlan(
  frames: readonly TimelapseFrame[],
  fps: VideoCadence,
  captureIntervalSeconds: number,
): TimelapsePlan {
  const seen = new Set<string>();
  const ordered = [...frames]
    .filter((frame) => Number.isFinite(Date.parse(frame.capturedAt)))
    .sort((left, right) => Date.parse(left.capturedAt) - Date.parse(right.capturedAt))
    .filter((frame) => {
      if (seen.has(frame.id)) return false;
      seen.add(frame.id);
      return true;
    });

  if (ordered.length === 0) {
    return {
      frames: [],
      frameCount: 0,
      durationSeconds: 0,
      missingRanges: [],
      warnings: ["NO_IMAGES"],
    };
  }

  const threshold = Math.max(1, captureIntervalSeconds || DEFAULT_CAPTURE_INTERVAL_SECONDS) * 3_000;
  const missingRanges: VideoMissingRange[] = [];

  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (!previous || !current) continue;

    const gap = Date.parse(current.capturedAt) - Date.parse(previous.capturedAt);
    if (gap > threshold) {
      missingRanges.push({ from: previous.capturedAt, to: current.capturedAt });
      if (missingRanges.length >= MAX_MISSING_RANGES) break;
    }
  }

  return {
    frames: ordered,
    frameCount: ordered.length,
    durationSeconds: Math.round((ordered.length / fps) * 1_000) / 1_000,
    missingRanges,
    warnings: missingRanges.length > 0 ? ["MISSING_IMAGES"] : [],
  };
}

export function renderConcatFile(frames: readonly TimelapseFrame[], fps: VideoCadence): string {
  const frameDuration = (1 / fps).toFixed(6);
  return `${frames
    .map((frame) => `file '${escapeConcatPath(frame.objectKey)}'\nduration ${frameDuration}`)
    .join("\n")}\n`;
}

export function buildFfmpegArgs(
  concatFilePath: string,
  outputPath: string,
  fps: VideoCadence,
): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    concatFilePath,
    "-r",
    String(fps),
    "-vf",
    "scale=in_range=full:out_range=limited",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    outputPath,
  ];
}

function escapeConcatPath(path: string): string {
  return path.replace(/'/g, "'\\''");
}

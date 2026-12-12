import type { TimelapseJobData } from "@camera-ftp/shared";

export const VIDEO_JOB_QUEUE = Symbol("VIDEO_JOB_QUEUE");

export type VideoJobQueue = {
  enqueue(data: TimelapseJobData): Promise<void>;
};

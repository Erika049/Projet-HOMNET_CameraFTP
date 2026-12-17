import type { IngestionJobData } from "@camera-ftp/shared";
import type { Job, JobType, Queue } from "bullmq";
import type { FailedIngestionJob, SweepQueue } from "./ingestion-sweep";

/** Tâches qui occupent encore un fichier de incoming/ (attente, reprise différée, en cours). */
const PENDING_STATES: JobType[] = [
  "active",
  "waiting",
  "delayed",
  "prioritized",
  "waiting-children",
];

/** File de réception vue par le rattrapage (CAM-12). */
export class BullSweepQueue implements SweepQueue {
  constructor(private readonly queue: Queue<IngestionJobData>) {}

  add(...args: Parameters<SweepQueue["add"]>): Promise<unknown> {
    const [name, data, options] = args;
    return this.queue.add(name, data, options);
  }

  async pendingObjectKeys(): Promise<Set<string>> {
    const jobs = await this.queue.getJobs(PENDING_STATES);
    return new Set(objectKeys(jobs));
  }

  async failedJobsByObjectKey(): Promise<Map<string, FailedIngestionJob>> {
    const jobs = (await this.queue.getJobs(["failed"])).filter(isJob);
    // Plusieurs tâches pour un même fichier (signalée par SFTPGo puis rattrapée) : la plus
    // récente est relancée.
    jobs.sort((a, b) => a.timestamp - b.timestamp);
    const byKey = new Map<string, FailedIngestionJob>();
    for (const job of jobs) {
      const key = job.data?.objectKey;
      if (!key) continue;
      byKey.set(key, {
        retry: () => job.retry("failed", { resetAttemptsMade: true, resetAttemptsStarted: true }),
      });
    }
    return byKey;
  }
}

function isJob(job: Job<IngestionJobData> | undefined | null): job is Job<IngestionJobData> {
  return Boolean(job);
}

function objectKeys(jobs: (Job<IngestionJobData> | undefined | null)[]): string[] {
  return jobs.filter(isJob).flatMap((job) => (job.data?.objectKey ? [job.data.objectKey] : []));
}

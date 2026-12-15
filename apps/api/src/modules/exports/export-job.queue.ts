import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { EXPORT_JOB_NAME, EXPORTS_QUEUE, type ExportJobData } from "@camera-ftp/shared";
import { Queue } from "bullmq";
import IORedis from "ioredis";

export const EXPORT_JOB_QUEUE = Symbol("EXPORT_JOB_QUEUE");

export type ExportJobQueue = {
  enqueue(data: ExportJobData): Promise<void>;
};

/** Producteur BullMQ de la file `exports` (worker `apps/worker`). */
@Injectable()
export class BullExportJobQueue implements ExportJobQueue, OnModuleDestroy {
  private queue: Queue<ExportJobData> | null = null;
  private connection: IORedis | null = null;

  async enqueue(data: ExportJobData): Promise<void> {
    await this.getQueue().add(EXPORT_JOB_NAME, data, {
      jobId: data.exportRequestId,
      attempts: 3,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: 100,
      removeOnFail: 100,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
    this.connection?.disconnect();
    this.queue = null;
    this.connection = null;
  }

  private getQueue(): Queue<ExportJobData> {
    if (!this.queue) {
      this.connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.queue = new Queue<ExportJobData>(EXPORTS_QUEUE, { connection: this.connection });
    }
    return this.queue;
  }
}

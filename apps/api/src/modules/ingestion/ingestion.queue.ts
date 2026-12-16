import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { INGESTION_JOB_NAME, INGESTION_QUEUE, type IngestionJobData } from "@camera-ftp/shared";
import { Queue } from "bullmq";
import IORedis from "ioredis";

export const INGESTION_JOB_QUEUE = Symbol("INGESTION_JOB_QUEUE");

export type IngestionJobQueue = {
  /** Ajoute le dépôt à traiter ; un même événement (eventId) n'est mis en file qu'une fois. */
  enqueue(data: IngestionJobData): Promise<void>;
};

@Injectable()
export class BullIngestionJobQueue implements IngestionJobQueue, OnModuleDestroy {
  private queue: Queue<IngestionJobData> | null = null;
  private connection: IORedis | null = null;

  async enqueue(data: IngestionJobData): Promise<void> {
    await this.getQueue().add(INGESTION_JOB_NAME, data, {
      jobId: data.eventId,
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: 1_000,
      removeOnFail: 5_000,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
    this.connection?.disconnect();
    this.queue = null;
    this.connection = null;
  }

  private getQueue(): Queue<IngestionJobData> {
    if (!this.queue) {
      this.connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.queue = new Queue<IngestionJobData>(INGESTION_QUEUE, { connection: this.connection });
    }
    return this.queue;
  }
}

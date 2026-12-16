import { Injectable, OnModuleDestroy } from "@nestjs/common";
import {
  TIMELAPSE_ATTEMPTS,
  TIMELAPSE_JOB_NAME,
  TIMELAPSE_QUEUE,
  type TimelapseJobData,
} from "@camera-ftp/shared";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import type { VideoJobQueue } from "./video.queue";

@Injectable()
export class BullVideoJobQueue implements VideoJobQueue, OnModuleDestroy {
  private queue: Queue<TimelapseJobData> | null = null;
  private connection: IORedis | null = null;

  async enqueue(data: TimelapseJobData): Promise<void> {
    await this.getQueue().add(TIMELAPSE_JOB_NAME, data, {
      jobId: data.requestId,
      attempts: TIMELAPSE_ATTEMPTS,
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

  private getQueue(): Queue<TimelapseJobData> {
    if (!this.queue) {
      this.connection = new IORedis(process.env.REDIS_URL ?? "redis://localhost:6379", {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.queue = new Queue<TimelapseJobData>(TIMELAPSE_QUEUE, {
        connection: this.connection,
      });
    }
    return this.queue;
  }
}

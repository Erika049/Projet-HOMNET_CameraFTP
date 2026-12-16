import { VIDEO_EVENT_JOB_NAME, type VideoEvent } from "@camera-ftp/shared";
import type { Queue } from "bullmq";
import type { TimelapseEvents } from "./timelapse.processor";

/** Fins de génération déposées dans la file video-events, consommée par l'API. */
export class BullTimelapseEvents implements TimelapseEvents {
  constructor(private readonly queue: Pick<Queue, "add">) {}

  async send(event: VideoEvent): Promise<void> {
    await this.queue.add(VIDEO_EVENT_JOB_NAME, event, {
      // Une notification par issue de génération, même si l'événement est rejoué.
      jobId: `${event.kind.toLowerCase()}-${event.requestId}`,
      attempts: 5,
      backoff: { type: "exponential", delay: 5_000 },
      removeOnComplete: { age: 24 * 60 * 60 },
      removeOnFail: { age: 7 * 24 * 60 * 60 },
    });
  }
}

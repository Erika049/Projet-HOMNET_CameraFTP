import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { VIDEO_EVENTS_QUEUE, videoEventSchema } from "@camera-ftp/shared";
import { UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { VideoNotifierService } from "./video-notifier.service";

/** Consomme la file video-events alimentée par le worker timelapse (fin de génération). */
@Injectable()
export class VideoEventsConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VideoEventsConsumer.name);
  private worker: Worker | null = null;
  private connection: Redis | null = null;

  constructor(
    private readonly notifier: VideoNotifierService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (this.config.NODE_ENV === "test") return; // les tests appellent le service directement
    this.connection = new Redis(this.config.REDIS_URL, { maxRetriesPerRequest: null });
    this.worker = new Worker(
      VIDEO_EVENTS_QUEUE,
      async (job) => {
        const event = videoEventSchema.safeParse(job.data);
        if (!event.success) throw new UnrecoverableError("Événement vidéo invalide.");
        await this.notifier.handle(event.data);
      },
      { connection: this.connection, concurrency: 2 },
    );
    this.worker.on("failed", (job, error) =>
      this.logger.warn(`Événement vidéo ${job?.id ?? "inconnu"} non traité : ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.connection?.quit();
  }
}

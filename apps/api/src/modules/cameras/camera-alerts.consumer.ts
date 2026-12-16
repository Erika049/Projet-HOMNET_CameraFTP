import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { CAMERA_ALERTS_QUEUE, cameraAlertSchema } from "@camera-ftp/shared";
import { UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { CameraAlertsService } from "./camera-alerts.service";

/** Consomme la file camera-alerts alimentée par le worker de réception (CAM-11). */
@Injectable()
export class CameraAlertsConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CameraAlertsConsumer.name);
  private worker: Worker | null = null;
  private connection: Redis | null = null;

  constructor(
    private readonly alerts: CameraAlertsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (this.config.NODE_ENV === "test") return; // les tests appellent le service directement
    this.connection = new Redis(this.config.REDIS_URL, { maxRetriesPerRequest: null });
    this.worker = new Worker(
      CAMERA_ALERTS_QUEUE,
      async (job) => {
        const alert = cameraAlertSchema.safeParse(job.data);
        if (!alert.success) throw new UnrecoverableError("Alerte de limite d'offre invalide.");
        await this.alerts.handle(alert.data);
      },
      { connection: this.connection, concurrency: 2 },
    );
    this.worker.on("failed", (job, error) =>
      this.logger.warn(`Alerte ${job?.id ?? "inconnue"} non traitée : ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.connection?.quit();
  }
}

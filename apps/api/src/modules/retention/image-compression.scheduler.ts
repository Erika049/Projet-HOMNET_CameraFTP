import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { ImageCompressionService } from "./image-compression.service";

const INTERVAL_MS = 60 * 60_000;
const LOCK_KEY = "lock:image-compression";

/**
 * Compression planifiée des images anciennes (CON-03, §10.3).
 * Exécution horaire par lots bornés, protégée par un verrou Redis pour ne tourner
 * que sur une instance à la fois. Pourra rejoindre `apps/worker` avec les autres
 * tâches planifiées.
 */
@Injectable()
export class ImageCompressionScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ImageCompressionScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly compression: ImageCompressionService,
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick(), INTERVAL_MS);
    setTimeout(() => void this.tick(), 15_000).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const locked = await this.redis.client.set(LOCK_KEY, String(process.pid), "EX", 600, "NX");
    if (locked !== "OK") return;
    try {
      const result = await this.compression.run();
      if (result && result.scanned > 0) {
        this.logger.log(JSON.stringify({ msg: "Compression tick", ...result }));
      }
    } catch (error) {
      this.logger.error(
        JSON.stringify({ msg: "Image compression failed", error: (error as Error).message }),
      );
    } finally {
      await this.redis.client.del(LOCK_KEY);
    }
  }
}

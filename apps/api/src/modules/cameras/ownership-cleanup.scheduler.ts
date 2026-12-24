import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { OwnershipCleanupService } from "./ownership-cleanup.service";

const INTERVAL_MS = 15 * 60_000;
const LOCK_KEY = "lock:ownership-cleanup";

/**
 * Déclenche la purge J+30 des images de l'ancien propriétaire (CON-08, PC-9).
 * Exécution toutes les 15 minutes, protégée par un verrou Redis ; la purge est
 * idempotente et marquée par `oldImagesDeletedAt`. Pourra rejoindre
 * `apps/worker` avec les autres tâches planifiées.
 */
@Injectable()
export class OwnershipCleanupScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OwnershipCleanupScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly cleanup: OwnershipCleanupService,
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick(), INTERVAL_MS);
    setTimeout(() => void this.tick(), 20_000).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const locked = await this.redis.client.set(LOCK_KEY, String(process.pid), "EX", 600, "NX");
    if (locked !== "OK") return;
    try {
      const result = await this.cleanup.run();
      if (result.transfersProcessed > 0) {
        this.logger.log(JSON.stringify({ msg: "Ownership cleanup tick", ...result }));
      }
    } catch (error) {
      this.logger.error(
        JSON.stringify({ msg: "Ownership cleanup failed", error: (error as Error).message }),
      );
    } finally {
      await this.redis.client.del(LOCK_KEY);
    }
  }
}

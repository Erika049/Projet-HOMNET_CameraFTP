import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RetentionEngineService } from "./retention-engine.service";

const INTERVAL_MS = 60 * 60_000;
const LOCK_KEY = "lock:retention-scheduler";

/**
 * Passe horaire du moteur de conservation (CON-01). Le CDC prévoit une exécution
 * nocturne ; le moteur est idempotent et purement fonction des dates J0, une
 * fréquence horaire garantit des transitions proches du changement de jour sans
 * jamais appliquer deux fois la même règle. Verrou Redis : une seule instance
 * à la fois. Pourra rejoindre `apps/worker` avec la file `retention`.
 */
@Injectable()
export class RetentionScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RetentionScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly engine: RetentionEngineService,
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
      await this.engine.runOnce();
    } catch (error) {
      this.logger.error(
        JSON.stringify({ msg: "Retention scheduler failed", error: (error as Error).message }),
      );
    }
  }
}

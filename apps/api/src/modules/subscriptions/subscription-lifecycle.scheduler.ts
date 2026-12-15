import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service";

const INTERVAL_MS = 60 * 60_000;
const LOCK_KEY = "lock:subscription-lifecycle";

/**
 * Passe horaire du cycle de vie des abonnements (ABO-02). Verrou Redis : une
 * seule instance. Pourra rejoindre `apps/worker` avec les autres planifications.
 */
@Injectable()
export class SubscriptionLifecycleScheduler
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SubscriptionLifecycleScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly lifecycle: SubscriptionLifecycleService,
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
      await this.lifecycle.runOnce();
    } catch (error) {
      this.logger.error(
        JSON.stringify({
          msg: "Subscription lifecycle failed",
          error: (error as Error).message,
        }),
      );
    }
  }
}

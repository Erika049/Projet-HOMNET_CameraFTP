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

const INTERVAL_MS = 15 * 60_000;
const LOCK_KEY = "lock:subscription-lifecycle";

/**
 * Fait avancer le cycle de vie des abonnements (rappels, grâce, expiration) toutes les
 * 15 minutes, sous verrou Redis pour ne tourner que sur une instance à la fois.
 */
@Injectable()
export class SubscriptionLifecycleScheduler implements OnApplicationBootstrap, OnModuleDestroy {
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
    setTimeout(() => void this.tick(), 15_000).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const locked = await this.redis.client.set(LOCK_KEY, String(process.pid), "EX", 600, "NX");
    if (locked !== "OK") return;
    try {
      const result = await this.lifecycle.advance();
      if (result.noticed || result.graced || result.expired) {
        this.logger.log(JSON.stringify({ msg: "Subscription lifecycle", ...result }));
      }
    } catch (error) {
      this.logger.error(
        JSON.stringify({ msg: "Subscription lifecycle failed", error: (error as Error).message }),
      );
    } finally {
      await this.redis.client.del(LOCK_KEY);
    }
  }
}

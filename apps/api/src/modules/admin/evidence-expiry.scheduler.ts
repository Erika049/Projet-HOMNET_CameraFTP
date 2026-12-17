import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { AdminConsoleService } from "./admin.service";

const INTERVAL_MS = 60 * 60_000;
const LOCK_KEY = "lock:evidence-expiry";

/**
 * Expire les Protections des preuves dont la durée validée est écoulée (CON-06).
 * Passage horaire, verrou Redis, idempotent : une protection ACTIVE dont
 * `protectedUntil` est dépassé passe EXPIRED et cesse de suspendre la
 * suppression. Migrable vers `apps/worker` avec les autres tâches planifiées.
 */
@Injectable()
export class EvidenceExpiryScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(EvidenceExpiryScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly console: AdminConsoleService,
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick(), INTERVAL_MS);
    setTimeout(() => void this.tick(), 30_000).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const locked = await this.redis.client.set(LOCK_KEY, String(process.pid), "EX", 600, "NX");
    if (locked !== "OK") return;
    try {
      const expired = await this.console.expireProtections();
      if (expired > 0) {
        this.logger.log(JSON.stringify({ msg: "Evidence expiry tick", expired }));
      }
    } catch (error) {
      this.logger.error(
        JSON.stringify({ msg: "Evidence expiry failed", error: (error as Error).message }),
      );
    } finally {
      await this.redis.client.del(LOCK_KEY);
    }
  }
}

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { ClientsService } from "./clients.service";

const INTERVAL_MS = 15 * 60_000;
const LOCK_KEY = "lock:termination-scheduler";

/**
 * Ferme l'accès des clients dont la résiliation arrive à échéance (ABO-04).
 * Exécution toutes les 15 minutes, protégée par un verrou Redis pour ne tourner que sur une
 * instance à la fois. Pourra rejoindre `apps/worker` avec les autres tâches planifiées.
 */
@Injectable()
export class TerminationScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TerminationScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly clients: ClientsService,
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick(), INTERVAL_MS);
    setTimeout(() => void this.tick(), 10_000).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const locked = await this.redis.client.set(LOCK_KEY, String(process.pid), "EX", 600, "NX");
    if (locked !== "OK") return;
    try {
      const closed = await this.clients.closeExpiredTerminations();
      if (closed) this.logger.log(JSON.stringify({ msg: "Terminations closed", count: closed }));
    } catch (error) {
      this.logger.error(
        JSON.stringify({ msg: "Termination scheduler failed", error: (error as Error).message }),
      );
    } finally {
      await this.redis.client.del(LOCK_KEY);
    }
  }
}

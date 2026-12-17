import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { FormerImagesPurgeService } from "./former-images-purge.service";
import { QuarantinePurgeService } from "./quarantine-purge.service";

const INTERVAL_MS = 60 * 60_000;
const FIRST_RUN_MS = 60_000;
const LOCK_KEY = "lock:purges";
const LOCK_SECONDS = 30 * 60;

/**
 * Lance chaque heure les purges automatiques : images d'avant transfert à J+30 (CON-08) et
 * fichiers de quarantaine expirés. Un verrou Redis garantit qu'une seule instance de l'API
 * purge à la fois ; chaque purge est idempotente et reprend où la précédente s'est arrêtée.
 */
@Injectable()
export class PurgesScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(PurgesScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly formerImages: FormerImagesPurgeService,
    private readonly quarantine: QuarantinePurgeService,
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick(), INTERVAL_MS);
    setTimeout(() => void this.tick(), FIRST_RUN_MS).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const locked = await this.redis.client.set(
      LOCK_KEY,
      String(process.pid),
      "EX",
      LOCK_SECONDS,
      "NX",
    );
    if (locked !== "OK") return;
    try {
      await this.step("Purge J+30 des caméras transférées", async () => {
        const reports = await this.formerImages.run();
        const deleted = reports.reduce((sum, r) => sum + r.imagesDeleted, 0);
        if (reports.length > 0) {
          this.logger.log(
            `Transferts traités : ${reports.length}, images supprimées : ${deleted}.`,
          );
        }
      });
      await this.step("Purge de la quarantaine", () => this.quarantine.run());
    } finally {
      await this.redis.client.del(LOCK_KEY);
    }
  }

  /** Une purge en échec n'empêche pas l'autre ; elle sera reprise au passage suivant. */
  private async step(label: string, run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.error(`${label} impossible : ${(error as Error).message}`);
    }
  }
}

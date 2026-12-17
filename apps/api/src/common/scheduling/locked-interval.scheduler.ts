import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import type { RedisService } from "../redis/redis.service";
import type { AppConfig } from "../../config/app-config";

/**
 * Tâche périodique de l'API protégée par un verrou Redis : une seule instance l'exécute à la
 * fois. Désactivée en test (les e2e appellent directement le service).
 */
export abstract class LockedIntervalScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  protected abstract readonly lockKey: string;
  protected abstract readonly intervalMs: number;
  protected readonly firstRunDelayMs: number = 15_000;
  protected readonly logger = new Logger(this.constructor.name);
  private timer: NodeJS.Timeout | null = null;

  protected constructor(
    private readonly redisService: RedisService,
    private readonly appConfig: AppConfig,
  ) {}

  /** Travail d'un passage ; renvoie un résumé journalisé s'il n'est pas vide. */
  protected abstract run(): Promise<Record<string, number>>;

  onApplicationBootstrap(): void {
    if (this.appConfig.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    setTimeout(() => void this.tick(), this.firstRunDelayMs).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const ttl = Math.max(60, Math.ceil(this.intervalMs / 1000));
    const locked = await this.redisService.client.set(
      this.lockKey,
      String(process.pid),
      "EX",
      ttl,
      "NX",
    );
    if (locked !== "OK") return;
    try {
      const result = await this.run();
      if (Object.values(result).some((n) => n > 0)) {
        this.logger.log(JSON.stringify({ msg: this.lockKey, ...result }));
      }
    } catch (error) {
      this.logger.error(
        JSON.stringify({ msg: `${this.lockKey} failed`, error: (error as Error).message }),
      );
    } finally {
      await this.redisService.client.del(this.lockKey);
    }
  }
}

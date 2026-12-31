import { Inject, Injectable } from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { LockedIntervalScheduler } from "../../common/scheduling/locked-interval.scheduler";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RetentionEngineService } from "./retention-engine.service";

/**
 * Moteur de conservation (CON-01) chaque heure : les étapes changent à minuit, heure de Douala,
 * et sont appliquées au plus tard une heure après. Chaque passage est idempotent.
 */
@Injectable()
export class RetentionEngineScheduler extends LockedIntervalScheduler {
  protected readonly lockKey = "lock:retention-engine";
  protected readonly intervalMs = 60 * 60_000;

  constructor(
    private readonly engine: RetentionEngineService,
    redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    super(redis, config);
  }

  protected async run(): Promise<Record<string, number>> {
    return { ...(await this.engine.run()) };
  }
}

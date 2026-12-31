import { Inject, Injectable } from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { LockedIntervalScheduler } from "../../common/scheduling/locked-interval.scheduler";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { ExportGenerationService } from "./export-generation.service";

/**
 * Exports d'archives (CON-05) chaque minute : expiration des archives à 7 jours, reprise des
 * générations interrompues, puis génération des demandes validées, une à la fois.
 */
@Injectable()
export class ExportsScheduler extends LockedIntervalScheduler {
  protected readonly lockKey = "lock:exports";
  protected readonly intervalMs = 60_000;

  constructor(
    private readonly generation: ExportGenerationService,
    redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    super(redis, config);
  }

  protected async run(): Promise<Record<string, number>> {
    return { ...(await this.generation.run(new Date(), 50_000)) };
  }
}

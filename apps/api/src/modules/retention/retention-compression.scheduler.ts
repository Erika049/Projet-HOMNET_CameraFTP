import { Inject, Injectable } from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { LockedIntervalScheduler } from "../../common/scheduling/locked-interval.scheduler";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RetentionCompressionService } from "./retention-compression.service";

/**
 * Compression des dossiers sortis de l'accès client (CON-03) toutes les 10 minutes, chaque
 * passage limité à 8 minutes : à 1 image/min et par caméra, le flux quotidien est absorbé
 * sans bloquer l'API.
 */
@Injectable()
export class RetentionCompressionScheduler extends LockedIntervalScheduler {
  protected readonly lockKey = "lock:retention-compression";
  protected readonly intervalMs = 10 * 60_000;
  protected override readonly firstRunDelayMs = 60_000;

  constructor(
    private readonly compression: RetentionCompressionService,
    redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    super(redis, config);
  }

  protected async run(): Promise<Record<string, number>> {
    return { ...(await this.compression.run(new Date(), 8 * 60_000)) };
  }
}

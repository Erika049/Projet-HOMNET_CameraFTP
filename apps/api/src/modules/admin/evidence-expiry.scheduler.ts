import { Inject, Injectable } from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { LockedIntervalScheduler } from "../../common/scheduling/locked-interval.scheduler";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { EvidenceProtectionService } from "./evidence-protection.service";

/** Fin automatique des protections des preuves échues, toutes les 15 minutes (CON-06). */
@Injectable()
export class EvidenceExpiryScheduler extends LockedIntervalScheduler {
  protected readonly lockKey = "lock:evidence-expiry";
  protected readonly intervalMs = 15 * 60_000;

  constructor(
    private readonly evidence: EvidenceProtectionService,
    redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    super(redis, config);
  }

  protected async run(): Promise<Record<string, number>> {
    return { expired: await this.evidence.expireDue() };
  }
}

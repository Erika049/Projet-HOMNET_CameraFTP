import { Inject, Injectable } from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { LockedIntervalScheduler } from "../../common/scheduling/locked-interval.scheduler";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service";

/** Cycle de vie des abonnements (rappels, grâce, expiration) toutes les 15 minutes. */
@Injectable()
export class SubscriptionLifecycleScheduler extends LockedIntervalScheduler {
  protected readonly lockKey = "lock:subscription-lifecycle";
  protected readonly intervalMs = 15 * 60_000;

  constructor(
    private readonly lifecycle: SubscriptionLifecycleService,
    redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    super(redis, config);
  }

  protected async run(): Promise<Record<string, number>> {
    return { ...(await this.lifecycle.advance()) };
  }
}

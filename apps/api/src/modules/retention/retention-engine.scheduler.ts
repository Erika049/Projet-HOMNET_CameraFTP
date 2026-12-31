import { Inject, Injectable } from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { LockedIntervalScheduler } from "../../common/scheduling/locked-interval.scheduler";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RetentionDeletionService } from "./retention-deletion.service";
import { RetentionEngineService } from "./retention-engine.service";
import { TerminationPurgeService } from "./termination-purge.service";

/**
 * Moteur de conservation (CON-01), suppression contrôlée des dossiers échus (CON-04, CON-07)
 * puis purge des clients résiliés en fin de fenêtre d'export (PC-9), chaque heure : les étapes changent à minuit, heure de Douala, et sont appliquées au
 * plus tard une heure après. Chaque passage est idempotent ; un échec de l'une des deux étapes
 * n'empêche pas l'autre.
 */
@Injectable()
export class RetentionEngineScheduler extends LockedIntervalScheduler {
  protected readonly lockKey = "lock:retention-engine";
  protected readonly intervalMs = 60 * 60_000;

  constructor(
    private readonly engine: RetentionEngineService,
    private readonly deletion: RetentionDeletionService,
    private readonly terminations: TerminationPurgeService,
    redis: RedisService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    super(redis, config);
  }

  protected async run(): Promise<Record<string, number>> {
    const summary: Record<string, number> = {};
    const step = async (prefix: string, work: () => Promise<object>) => {
      try {
        for (const [key, value] of Object.entries(await work())) {
          summary[`${prefix}.${key}`] = value as number;
        }
      } catch (error) {
        summary[`${prefix}.error`] = 1;
        this.logger.error(`${prefix} : ${(error as Error).message}`);
      }
    };
    await step("stages", () => this.engine.run());
    await step("deletion", () => this.deletion.run());
    await step("terminations", () => this.terminations.run());
    return summary;
  }
}

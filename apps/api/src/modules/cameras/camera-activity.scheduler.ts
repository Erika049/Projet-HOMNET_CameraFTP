import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { RedisService } from "../../common/redis/redis.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { CameraActivityService } from "./camera-activity.service";

const INTERVAL_MS = 60_000;
const LOCK_KEY = "lock:camera-activity";

/**
 * Vérifie chaque minute l'activité des caméras (CAM-06). Un verrou Redis garantit qu'une
 * seule instance de l'API fait la vérification à la fois.
 */
@Injectable()
export class CameraActivityScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CameraActivityScheduler.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly activity: CameraActivityService,
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.NODE_ENV === "test") return;
    this.timer = setInterval(() => void this.tick(), INTERVAL_MS);
    setTimeout(() => void this.tick(), 15_000).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    const locked = await this.redis.client.set(LOCK_KEY, String(process.pid), "EX", 120, "NX");
    if (locked !== "OK") return;
    try {
      const { wentOffline, backOnline } = await this.activity.sweep();
      if (wentOffline || backOnline) {
        this.logger.log(`Caméras : ${wentOffline} hors ligne, ${backOnline} de retour en ligne.`);
      }
    } catch (error) {
      this.logger.error(
        `Vérification de l'activité des caméras impossible : ${(error as Error).message}`,
      );
    } finally {
      await this.redis.client.del(LOCK_KEY);
    }
  }
}

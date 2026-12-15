import { Inject, Injectable, Logger, type OnApplicationBootstrap } from "@nestjs/common";
import { SftpgoGateway } from "../cameras/sftpgo.gateway";
import { INGESTION_HOOK_CONFIG, type IngestionHookConfig } from "./ingestion.config";

/**
 * Installe dans SFTPGo, au démarrage de l'API, l'appel qui signale chaque dépôt de caméra
 * (action HTTP + règle). Sans effet bloquant : si SFTPGo est indisponible, l'API démarre et
 * l'installation sera refaite au prochain démarrage.
 */
@Injectable()
export class IngestionHookProvisioner implements OnApplicationBootstrap {
  private readonly logger = new Logger(IngestionHookProvisioner.name);

  constructor(
    private readonly gateway: SftpgoGateway,
    @Inject(INGESTION_HOOK_CONFIG) private readonly config: IngestionHookConfig,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.provision) return;
    void this.provision();
  }

  async provision(): Promise<boolean> {
    try {
      await this.gateway.ensureUploadHook({
        endpoint: this.config.url,
        secret: this.config.secret,
      });
      this.logger.log(`Signalement des dépôts SFTPGo actif vers ${this.config.url}.`);
      return true;
    } catch {
      this.logger.warn("SFTPGo indisponible : signalement des dépôts non installé.");
      return false;
    }
  }
}

import { Injectable, Logger } from "@nestjs/common";
import { QUARANTINE_PREFIX } from "@camera-ftp/shared";
import { readQuarantineRetentionDays } from "../../common/settings/reception-settings";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { SYSTEM_META } from "../../common/request-meta";
import { MinioService } from "../../common/storage/minio.service";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, SYSTEM_ACTOR } from "../audit/audit.service";

const DAY_MS = 86_400_000;
const BATCH = 1000;

export interface QuarantinePurgeReport {
  retentionDays: number;
  filesDeleted: number;
}

/**
 * Purge de la quarantaine (CAM-04) : un fichier refusé est gardé sous
 * `quarantine/<caméra>/AAAA/MM/JJ/` le temps du diagnostic par HOMNET (§11), puis supprimé
 * passé la durée réglée dans Paramètres → Réception (30 jours par défaut). La date de dépôt
 * dans MinIO fait foi : les fichiers sans ligne de journal sont purgés aussi. Le journal de
 * réception est conservé ; seul son lien vers le fichier supprimé est effacé.
 */
@Injectable()
export class QuarantinePurgeService {
  private readonly logger = new Logger(QuarantinePurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MinioService,
    private readonly settings: PlatformSettingsService,
    private readonly audit: AuditService,
  ) {}

  /** `prefix` : toute la quarantaine par défaut, un sous-dossier pour cibler une caméra. */
  async run(
    now: Date = new Date(),
    prefix = `${QUARANTINE_PREFIX}/`,
  ): Promise<QuarantinePurgeReport> {
    if (!prefix.startsWith(`${QUARANTINE_PREFIX}/`)) {
      throw new Error(`Purge refusée hors de la quarantaine : ${prefix}`);
    }
    const retentionDays = await readQuarantineRetentionDays(this.settings);
    const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
    let filesDeleted = 0;
    let batch: string[] = [];
    const flush = async () => {
      if (batch.length === 0) return;
      await this.storage.removeObjectsOrThrow(batch);
      await this.prisma.receptionLog.updateMany({
        where: { quarantineKey: { in: batch } },
        data: { quarantineKey: null },
      });
      filesDeleted += batch.length;
      batch = [];
    };
    try {
      for await (const object of this.storage.listObjects(prefix)) {
        if (object.lastModified >= cutoff) continue;
        batch.push(object.key);
        if (batch.length >= BATCH) await flush();
      }
      await flush();
    } finally {
      if (filesDeleted > 0) {
        this.logger.log(
          `Quarantaine : ${filesDeleted} fichier(s) de plus de ${retentionDays} j supprimé(s).`,
        );
        await this.audit.recordSafely({
          action: "reception.quarantine_purged",
          actor: SYSTEM_ACTOR,
          meta: SYSTEM_META,
          target: { type: "storage", label: prefix },
          metadata: { filesDeleted, retentionDays, before: cutoff.toISOString() },
        });
      }
    }
    return { retentionDays, filesDeleted };
  }
}

import { Module } from "@nestjs/common";
import { StorageModule } from "../../common/storage/storage.module";
import { DatabaseModule } from "../../database/database.module";
import { FormerImagesPurgeService } from "./former-images-purge.service";
import { PurgesScheduler } from "./purges.scheduler";
import { QuarantinePurgeService } from "./quarantine-purge.service";

/** Purges automatiques des données arrivées à échéance (CON-08, quarantaine CAM-04). */
@Module({
  imports: [DatabaseModule, StorageModule],
  providers: [FormerImagesPurgeService, QuarantinePurgeService, PurgesScheduler],
  exports: [FormerImagesPurgeService, QuarantinePurgeService],
})
export class PurgesModule {}

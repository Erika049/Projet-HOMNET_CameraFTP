import { Module } from "@nestjs/common";
import { StorageModule as ObjectStorageModule } from "../../common/storage/storage.module";
import { StorageModule } from "../../storage/storage.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { ExportGenerationService } from "./export-generation.service";
import { ExportWindowService } from "./export-window.service";
import { ExportsAdminController } from "./exports-admin.controller";
import { ExportsAdminService } from "./exports-admin.service";
import { ExportsScheduler } from "./exports.scheduler";

/** Exports d'archives (CON-05, §10.6, PC-9) : fenêtres, génération, remise. */
@Module({
  imports: [ObjectStorageModule, StorageModule, NotificationsModule],
  controllers: [ExportsAdminController],
  providers: [ExportWindowService, ExportGenerationService, ExportsAdminService, ExportsScheduler],
  exports: [ExportWindowService, ExportGenerationService],
})
export class ExportsModule {}

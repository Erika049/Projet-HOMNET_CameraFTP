import { Module } from "@nestjs/common";
import { StorageModule } from "../../common/storage/storage.module";
import { DatabaseModule } from "../../database/database.module";
import { EXPORT_JOB_QUEUE, BullExportJobQueue } from "./export-job.queue";
import { ExportWindowsService } from "./export-windows.service";
import { AdminExportsService } from "./exports.service";
import { AdminExportsController } from "./exports.controller";

@Module({
  imports: [DatabaseModule, StorageModule],
  controllers: [AdminExportsController],
  providers: [
    ExportWindowsService,
    AdminExportsService,
    { provide: EXPORT_JOB_QUEUE, useClass: BullExportJobQueue },
  ],
  exports: [EXPORT_JOB_QUEUE, AdminExportsService, ExportWindowsService],
})
export class ExportsModule {}

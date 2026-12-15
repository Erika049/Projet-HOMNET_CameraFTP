import { Module } from "@nestjs/common";
import { StorageModule as ObjectStorageModule } from "../../common/storage/storage.module";
import { FolderPurgeService } from "./folder-purge.service";
import { ImageCompressionScheduler } from "./image-compression.scheduler";
import { ImageCompressionService } from "./image-compression.service";
import { RetentionAdminController } from "./retention.controller";
import { RetentionEngineService } from "./retention-engine.service";
import { RetentionScheduler } from "./retention.scheduler";
import { RetentionAdminService } from "./retention.service";

@Module({
  imports: [ObjectStorageModule],
  controllers: [RetentionAdminController],
  providers: [
    RetentionAdminService,
    RetentionEngineService,
    RetentionScheduler,
    ImageCompressionService,
    ImageCompressionScheduler,
    FolderPurgeService,
  ],
  exports: [RetentionEngineService],
})
export class RetentionModule {}

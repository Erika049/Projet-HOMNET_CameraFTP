import { Module } from "@nestjs/common";
import { StorageModule } from "../../common/storage/storage.module";
import { RetentionCompressionScheduler } from "./retention-compression.scheduler";
import { RetentionCompressionService } from "./retention-compression.service";
import { RetentionDeletionService } from "./retention-deletion.service";
import { TerminationPurgeService } from "./termination-purge.service";
import { RetentionEngineScheduler } from "./retention-engine.scheduler";
import { RetentionEngineService } from "./retention-engine.service";
import { RetentionAdminController } from "./retention.controller";
import { RetentionAdminService } from "./retention.service";

@Module({
  imports: [StorageModule],
  controllers: [RetentionAdminController],
  providers: [
    RetentionAdminService,
    RetentionEngineService,
    RetentionEngineScheduler,
    RetentionCompressionService,
    RetentionCompressionScheduler,
    RetentionDeletionService,
    TerminationPurgeService,
  ],
  exports: [
    RetentionEngineService,
    RetentionCompressionService,
    RetentionDeletionService,
    TerminationPurgeService,
  ],
})
export class RetentionModule {}

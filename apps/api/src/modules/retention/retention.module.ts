import { Module } from "@nestjs/common";
import { RetentionEngineScheduler } from "./retention-engine.scheduler";
import { RetentionEngineService } from "./retention-engine.service";
import { RetentionAdminController } from "./retention.controller";
import { RetentionAdminService } from "./retention.service";

@Module({
  controllers: [RetentionAdminController],
  providers: [RetentionAdminService, RetentionEngineService, RetentionEngineScheduler],
  exports: [RetentionEngineService],
})
export class RetentionModule {}

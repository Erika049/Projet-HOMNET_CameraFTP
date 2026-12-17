import { Module } from "@nestjs/common";
import { RetentionAdminController } from "./retention.controller";
import { RetentionEngineService } from "./retention-engine.service";
import { RetentionScheduler } from "./retention.scheduler";
import { RetentionAdminService } from "./retention.service";

@Module({
  controllers: [RetentionAdminController],
  providers: [RetentionAdminService, RetentionEngineService, RetentionScheduler],
  exports: [RetentionEngineService],
})
export class RetentionModule {}

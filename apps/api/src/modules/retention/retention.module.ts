import { Module } from "@nestjs/common";
import { RetentionAdminController } from "./retention.controller";
import { RetentionAdminService } from "./retention.service";

@Module({
  controllers: [RetentionAdminController],
  providers: [RetentionAdminService],
})
export class RetentionModule {}

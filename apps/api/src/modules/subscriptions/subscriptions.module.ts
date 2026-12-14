import { Module } from "@nestjs/common";
import { SubscriptionsAdminController } from "./subscriptions.controller";
import { SubscriptionsAdminService } from "./subscriptions.service";

@Module({
  controllers: [SubscriptionsAdminController],
  providers: [SubscriptionsAdminService],
})
export class SubscriptionsModule {}

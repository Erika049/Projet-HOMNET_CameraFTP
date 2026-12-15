import { Module } from "@nestjs/common";
import { SubscriptionsAdminController } from "./subscriptions.controller";
import { ClientSubscriptionsService } from "./client-subscriptions.service";
import { SubscriptionsAdminService } from "./subscriptions.service";

@Module({
  controllers: [SubscriptionsAdminController],
  providers: [SubscriptionsAdminService, ClientSubscriptionsService],
  exports: [ClientSubscriptionsService],
})
export class SubscriptionsModule {}

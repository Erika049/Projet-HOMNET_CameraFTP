import { Module } from "@nestjs/common";
import { SubscriptionsAdminController } from "./subscriptions.controller";
import { ClientSubscriptionsService } from "./client-subscriptions.service";
import { SubscriptionsAdminService } from "./subscriptions.service";
import { SubscriptionLifecycleScheduler } from "./subscription-lifecycle.scheduler";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service";

@Module({
  controllers: [SubscriptionsAdminController],
  providers: [
    SubscriptionsAdminService,
    ClientSubscriptionsService,
    SubscriptionLifecycleService,
    SubscriptionLifecycleScheduler,
  ],
  exports: [ClientSubscriptionsService, SubscriptionLifecycleService],
})
export class SubscriptionsModule {}

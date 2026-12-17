import { Module } from "@nestjs/common";
import { QuotasController, SubscriptionsAdminController } from "./subscriptions.controller";
import { ClientSubscriptionsService } from "./client-subscriptions.service";
import { QuotasService } from "./quotas.service";
import { SubscriptionLifecycleScheduler } from "./subscription-lifecycle.scheduler";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service";
import { SubscriptionsAdminService } from "./subscriptions.service";

@Module({
  controllers: [SubscriptionsAdminController, QuotasController],
  providers: [
    SubscriptionsAdminService,
    ClientSubscriptionsService,
    QuotasService,
    SubscriptionLifecycleService,
    SubscriptionLifecycleScheduler,
  ],
  exports: [ClientSubscriptionsService],
})
export class SubscriptionsModule {}

import { Module } from "@nestjs/common";
import {
  ClientSubscriptionController,
  QuotasController,
  SubscriptionActionsController,
  SubscriptionsAdminController,
} from "./subscriptions.controller";
import { ClientSubscriptionsService } from "./client-subscriptions.service";
import { QuotasService } from "./quotas.service";
import { SubscriptionLifecycleScheduler } from "./subscription-lifecycle.scheduler";
import { SubscriptionLifecycleService } from "./subscription-lifecycle.service";
import { SubscriptionsAdminService } from "./subscriptions.service";

@Module({
  controllers: [
    SubscriptionsAdminController,
    ClientSubscriptionController,
    SubscriptionActionsController,
    QuotasController,
  ],
  providers: [
    SubscriptionsAdminService,
    ClientSubscriptionsService,
    SubscriptionLifecycleService,
    SubscriptionLifecycleScheduler,
    QuotasService,
  ],
  exports: [ClientSubscriptionsService],
})
export class SubscriptionsModule {}

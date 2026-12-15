import { Module } from "@nestjs/common";
import { QuotasController, SubscriptionsAdminController } from "./subscriptions.controller";
import { QuotasService } from "./quotas.service";
import { SubscriptionsAdminService } from "./subscriptions.service";

@Module({
  controllers: [SubscriptionsAdminController, QuotasController],
  providers: [SubscriptionsAdminService, QuotasService],
})
export class SubscriptionsModule {}

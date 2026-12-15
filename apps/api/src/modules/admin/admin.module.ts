import { Module } from "@nestjs/common";
import { ExportsModule } from "../exports/exports.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";
import { EvidenceExpiryScheduler } from "./evidence-expiry.scheduler";
import { AdminSearchService } from "./search.service";

@Module({
  imports: [NotificationsModule, ExportsModule],
  controllers: [AdminConsoleController],
  providers: [AdminConsoleService, EvidenceExpiryScheduler, AdminSearchService],
})
export class AdminModule {}

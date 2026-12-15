import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";
import { EvidenceExpiryScheduler } from "./evidence-expiry.scheduler";

@Module({
  imports: [NotificationsModule],
  controllers: [AdminConsoleController],
  providers: [AdminConsoleService, EvidenceExpiryScheduler],
})
export class AdminModule {}

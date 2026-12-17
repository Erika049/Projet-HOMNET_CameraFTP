import { Module } from "@nestjs/common";
import { CamerasModule } from "../cameras/cameras.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";
import { EvidenceExpiryScheduler } from "./evidence-expiry.scheduler";
import { EvidenceProtectionService } from "./evidence-protection.service";
import { GlobalSearchService } from "./global-search.service";

@Module({
  imports: [NotificationsModule, CamerasModule],
  controllers: [AdminConsoleController],
  providers: [
    AdminConsoleService,
    EvidenceProtectionService,
    EvidenceExpiryScheduler,
    GlobalSearchService,
  ],
  exports: [EvidenceProtectionService],
})
export class AdminModule {}

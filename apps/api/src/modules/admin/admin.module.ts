import { Module } from "@nestjs/common";
import { CamerasModule } from "../cameras/cameras.module";
import { ExportsModule } from "../exports/exports.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";
import { EvidenceExpiryScheduler } from "./evidence-expiry.scheduler";
import { EvidenceProtectionService } from "./evidence-protection.service";
import { GlobalSearchService } from "./global-search.service";
import { IncidentsService } from "./incidents.service";

@Module({
  imports: [NotificationsModule, CamerasModule, ExportsModule],
  controllers: [AdminConsoleController],
  providers: [
    AdminConsoleService,
    EvidenceProtectionService,
    EvidenceExpiryScheduler,
    GlobalSearchService,
    IncidentsService,
  ],
  exports: [EvidenceProtectionService],
})
export class AdminModule {}

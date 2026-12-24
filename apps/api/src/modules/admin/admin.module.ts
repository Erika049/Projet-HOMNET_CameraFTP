import { Module } from "@nestjs/common";
import { CamerasModule } from "../cameras/cameras.module";
import { ExportsModule } from "../exports/exports.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";
import { AdminSearchService } from "./search.service";
import { EvidenceExpiryScheduler } from "./evidence-expiry.scheduler";

@Module({
  imports: [NotificationsModule, CamerasModule, ExportsModule],
  controllers: [AdminConsoleController],
  providers: [AdminConsoleService, EvidenceExpiryScheduler, AdminSearchService],
})
export class AdminModule {}

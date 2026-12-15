import { Module } from "@nestjs/common";
import { ExportsModule } from "../exports/exports.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";

@Module({
  imports: [NotificationsModule, ExportsModule],
  controllers: [AdminConsoleController],
  providers: [AdminConsoleService],
})
export class AdminModule {}

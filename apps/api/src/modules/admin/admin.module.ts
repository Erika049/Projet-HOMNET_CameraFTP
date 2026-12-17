import { Module } from "@nestjs/common";
import { CamerasModule } from "../cameras/cameras.module";
import { ExportsModule } from "../exports/exports.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";

@Module({
  imports: [NotificationsModule, CamerasModule, ExportsModule],
  controllers: [AdminConsoleController],
  providers: [AdminConsoleService],
})
export class AdminModule {}

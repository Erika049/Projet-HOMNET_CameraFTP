import { Module } from "@nestjs/common";
import { CamerasModule } from "../cameras/cameras.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";

@Module({
  imports: [NotificationsModule, CamerasModule],
  controllers: [AdminConsoleController],
  providers: [AdminConsoleService],
})
export class AdminModule {}

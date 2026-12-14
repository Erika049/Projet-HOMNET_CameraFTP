import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { AdminConsoleController } from "./admin.controller";
import { AdminConsoleService } from "./admin.service";

@Module({
  imports: [NotificationsModule],
  controllers: [AdminConsoleController],
  providers: [AdminConsoleService],
})
export class AdminModule {}

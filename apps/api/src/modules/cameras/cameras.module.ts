import { CameraAlertsConsumer } from "./camera-alerts.consumer";
import { CameraAlertsService } from "./camera-alerts.service";
import { CameraActivityScheduler } from "./camera-activity.scheduler";
import { CameraActivityService } from "./camera-activity.service";
import { Module } from "@nestjs/common";
import { ClientsModule } from "../clients/clients.module";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { AdminCamerasController } from "./admin-cameras.controller";
import { CameraTransferAccountsService } from "./camera-transfer-accounts.service";
import { CamerasPresenter } from "./cameras.presenter";
import { CamerasRepository } from "./cameras.repository";
import { CamerasService } from "./cameras.service";
import { PortalCamerasController } from "./portal-cameras.controller";
import { SFTPGO_CONFIG, loadSftpgoConfig } from "./sftpgo.config";
import { SftpgoGateway } from "./sftpgo.gateway";

@Module({
  imports: [ClientsModule, SubscriptionsModule],
  controllers: [AdminCamerasController, PortalCamerasController],
  providers: [
    CameraActivityService,
    CameraActivityScheduler,
    CameraAlertsConsumer,
    CameraAlertsService,
    CamerasPresenter,
    CamerasRepository,
    CamerasService,
    CameraTransferAccountsService,
    SftpgoGateway,
    { provide: SFTPGO_CONFIG, useFactory: loadSftpgoConfig },
  ],
  exports: [
    CamerasPresenter,
    CamerasRepository,
    CamerasService,
    CameraTransferAccountsService,
    SftpgoGateway,
  ],
})
export class CamerasModule {}

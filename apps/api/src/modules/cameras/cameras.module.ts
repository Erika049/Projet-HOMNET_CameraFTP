import { CameraAlertsConsumer } from "./camera-alerts.consumer";
import { CameraAlertsService } from "./camera-alerts.service";
import { CameraActivityScheduler } from "./camera-activity.scheduler";
import { CameraActivityService } from "./camera-activity.service";
import { Module } from "@nestjs/common";
import { StorageModule as ObjectStorageModule } from "../../common/storage/storage.module";
import { ClientsModule } from "../clients/clients.module";
import { AdminCamerasController } from "./admin-cameras.controller";
import { CameraTransferAccountsService } from "./camera-transfer-accounts.service";
import { CamerasPresenter } from "./cameras.presenter";
import { CamerasRepository } from "./cameras.repository";
import { CamerasService } from "./cameras.service";
import { OwnershipCleanupScheduler } from "./ownership-cleanup.scheduler";
import { OwnershipCleanupService } from "./ownership-cleanup.service";
import { PortalCamerasController } from "./portal-cameras.controller";
import { SFTPGO_CONFIG, loadSftpgoConfig } from "./sftpgo.config";
import { SftpgoGateway } from "./sftpgo.gateway";

@Module({
  imports: [ClientsModule, ObjectStorageModule],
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
    OwnershipCleanupService,
    OwnershipCleanupScheduler,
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

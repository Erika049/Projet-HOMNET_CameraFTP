import { Module } from "@nestjs/common";
import { AdminCamerasController } from "./admin-cameras.controller";
import { CamerasPresenter } from "./cameras.presenter";
import { CamerasRepository } from "./cameras.repository";
import { CamerasService } from "./cameras.service";
import { PortalCamerasController } from "./portal-cameras.controller";

@Module({
  controllers: [AdminCamerasController, PortalCamerasController],
  providers: [CamerasPresenter, CamerasRepository, CamerasService],
  exports: [CamerasPresenter, CamerasRepository, CamerasService],
})
export class CamerasModule {}

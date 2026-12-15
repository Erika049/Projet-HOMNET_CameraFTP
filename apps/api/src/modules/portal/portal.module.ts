import { Module } from "@nestjs/common";
import { DatabaseModule } from "../../database/database.module";
import { StorageModule } from "../../storage/storage.module";
import { PortalController } from "./portal.controller";
import { PortalPresenter } from "./portal.presenter";
import { PortalRepository } from "./portal.repository";
import { PortalService } from "./portal.service";

@Module({
  imports: [DatabaseModule, StorageModule],
  controllers: [PortalController],
  providers: [PortalRepository, PortalPresenter, PortalService],
})
export class PortalModule {}

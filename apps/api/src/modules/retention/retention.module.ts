import { Module } from "@nestjs/common";
import { StorageModule as ObjectStorageModule } from "../../common/storage/storage.module";
import { FolderPurgeService } from "./folder-purge.service";
import { RetentionAdminController } from "./retention.controller";
import { RetentionAdminService } from "./retention.service";

@Module({
  imports: [ObjectStorageModule],
  controllers: [RetentionAdminController],
  providers: [RetentionAdminService, FolderPurgeService],
})
export class RetentionModule {}

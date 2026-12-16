import { Module } from "@nestjs/common";
import { CamerasModule } from "../cameras/cameras.module";
import { INGESTION_HOOK_CONFIG, loadIngestionHookConfig } from "./ingestion.config";
import { IngestionController } from "./ingestion.controller";
import { IngestionHookProvisioner } from "./ingestion-hook.provisioner";
import { BullIngestionJobQueue, INGESTION_JOB_QUEUE } from "./ingestion.queue";
import { IngestionService } from "./ingestion.service";

@Module({
  imports: [CamerasModule],
  controllers: [IngestionController],
  providers: [
    IngestionService,
    IngestionHookProvisioner,
    { provide: INGESTION_HOOK_CONFIG, useFactory: () => loadIngestionHookConfig() },
    { provide: INGESTION_JOB_QUEUE, useClass: BullIngestionJobQueue },
  ],
})
export class IngestionModule {}

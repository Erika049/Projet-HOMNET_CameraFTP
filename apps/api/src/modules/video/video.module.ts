import { Module } from "@nestjs/common";
import { AuthModule } from "../../auth/auth.module";
import { ClientAuthGuard } from "../../auth/client-auth.guard";
import { DatabaseModule } from "../../database/database.module";
import { StorageModule } from "../../storage/storage.module";
import { BullVideoJobQueue } from "./bull-video-job.queue";
import { VIDEO_JOB_QUEUE } from "./video.queue";
import { VideoController } from "./video.controller";
import { VideoPolicyService } from "./video-policy.service";
import { VideoPresenter } from "./video.presenter";
import { VideoRepository } from "./video.repository";
import { VideoService } from "./video.service";

@Module({
  imports: [AuthModule, DatabaseModule, StorageModule],
  controllers: [VideoController],
  providers: [
    ClientAuthGuard,
    VideoPolicyService,
    VideoRepository,
    VideoPresenter,
    VideoService,
    { provide: VIDEO_JOB_QUEUE, useClass: BullVideoJobQueue },
  ],
  exports: [VideoPolicyService, VideoRepository, VideoService],
})
export class VideoModule {}

import { Module } from "@nestjs/common";
import { ClientAuthGuard } from "../../auth/client-auth.guard";
import { DatabaseModule } from "../../database/database.module";
import { StorageModule } from "../../storage/storage.module";
import { BullVideoJobQueue } from "./bull-video-job.queue";
import { VideoEventsConsumer } from "./video-events.consumer";
import { VideoNotifierService } from "./video-notifier.service";
import { VIDEO_JOB_QUEUE } from "./video.queue";
import { VideoController } from "./video.controller";
import { VideoPolicyService } from "./video-policy.service";
import { VideoPresenter } from "./video.presenter";
import { VideoRepository } from "./video.repository";
import { VideoService } from "./video.service";

@Module({
  imports: [DatabaseModule, StorageModule],
  controllers: [VideoController],
  providers: [
    ClientAuthGuard,
    VideoPolicyService,
    VideoRepository,
    VideoPresenter,
    VideoService,
    VideoNotifierService,
    VideoEventsConsumer,
    { provide: VIDEO_JOB_QUEUE, useClass: BullVideoJobQueue },
  ],
  exports: [VideoPolicyService, VideoRepository, VideoService, VideoNotifierService],
})
export class VideoModule {}

import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { VideoModule } from "./modules/video/video.module";

@Module({
  imports: [VideoModule],
  controllers: [HealthController],
})
export class AppModule {}

import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { HealthController } from "./health.controller";
import { VideoModule } from "./modules/video/video.module";

@Module({
  imports: [AuthModule, VideoModule],
  controllers: [HealthController],
})
export class AppModule {}

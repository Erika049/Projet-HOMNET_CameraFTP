import { type MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { HttpErrorFilter } from "./common/errors";
import { RedisModule } from "./common/redis/redis.service";
import { PlatformSettingsModule } from "./common/settings/platform-settings.module";
import { requestIdMiddleware } from "./common/request-meta";
import { AppConfigModule } from "./config/config.module";
import { DatabaseModule } from "./database/database.module";
import { HealthController } from "./health.controller";
import { AdminModule } from "./modules/admin/admin.module";
import { AuditModule } from "./modules/audit/audit.module";
import { CamerasModule } from "./modules/cameras/cameras.module";
import { ClientsModule } from "./modules/clients/clients.module";
import { IngestionModule } from "./modules/ingestion/ingestion.module";
import { IdentityModule } from "./modules/identity/identity.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { PortalModule } from "./modules/portal/portal.module";
import { ExportsModule } from "./modules/exports/exports.module";
import { PurgesModule } from "./modules/purges/purges.module";
import { RetentionModule } from "./modules/retention/retention.module";
import { SubscriptionsModule } from "./modules/subscriptions/subscriptions.module";
import { VideoModule } from "./modules/video/video.module";

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    RedisModule,
    PlatformSettingsModule,
    AuditModule,
    NotificationsModule,
    IdentityModule,
    ClientsModule,
    CamerasModule,
    IngestionModule,
    VideoModule,
    AdminModule,
    PortalModule,
    RetentionModule,
    SubscriptionsModule,
    PurgesModule,
    ExportsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: HttpErrorFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(requestIdMiddleware).forRoutes("*");
  }
}

import { Global, Module } from "@nestjs/common";
import { PlatformSettingsService } from "./platform-settings.service";

/** Paramètres globaux : injectables partout sans import explicite. */
@Global()
@Module({
  providers: [PlatformSettingsService],
  exports: [PlatformSettingsService],
})
export class PlatformSettingsModule {}

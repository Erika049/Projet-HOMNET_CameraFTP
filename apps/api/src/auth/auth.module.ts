import { Module } from "@nestjs/common";
import { DatabaseModule } from "../database/database.module";
import { AccessTokenGuard } from "./access-token.guard";
import { AUTH_CONFIG, loadAuthConfig } from "./auth.config";
import { AuthCacheService } from "./auth-cache.service";
import { AuthController } from "./auth.controller";
import { AuthNotifier } from "./auth.notifier";
import { AuthRepository } from "./auth.repository";
import { AuthService } from "./auth.service";
import { PasswordService } from "./password.service";
import { TokenService } from "./token.service";

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthRepository,
    AuthService,
    AuthCacheService,
    AuthNotifier,
    PasswordService,
    TokenService,
    AccessTokenGuard,
    { provide: AUTH_CONFIG, useFactory: loadAuthConfig },
  ],
  exports: [AUTH_CONFIG, AccessTokenGuard, AuthService, AuthRepository, TokenService],
})
export class AuthModule {}

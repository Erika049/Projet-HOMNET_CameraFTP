import { Global, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { JwtModule } from "@nestjs/jwt";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { FileAccessService } from "./file-access.service";
import { FilesController } from "./files.controller";
import { JwtAuthGuard, PermissionsGuard } from "./guards/auth.guards";
import { OtpService } from "./otp.service";
import { PasswordResetService } from "./password-reset.service";
import { PasswordService } from "./password.service";
import { SessionStateService } from "./session-state.service";
import { StaffController } from "./staff.controller";
import { StaffService } from "./staff.service";
import { TokenService } from "./token.service";

/**
 * Authentification, sessions, profils et contrôle d'accès (Dév. 2).
 * Les gardes sont globaux : toute route est authentifiée sauf `@Public()`.
 */
@Global()
@Module({
  imports: [JwtModule.register({})],
  controllers: [AuthController, StaffController, FilesController],
  providers: [
    AuthService,
    OtpService,
    PasswordService,
    PasswordResetService,
    SessionStateService,
    StaffService,
    TokenService,
    FileAccessService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [
    PasswordService,
    PasswordResetService,
    SessionStateService,
    TokenService,
    FileAccessService,
  ],
})
export class IdentityModule {}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
  UnprocessableEntityException,
  UseGuards,
} from "@nestjs/common";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  otpResendSchema,
  otpVerifySchema,
  resetPasswordSchema,
  type AuthMe,
  type AuthSession,
  type ChangePasswordInput,
  type OtpChallenge,
} from "@camera-ftp/shared";
import {
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from "@nestjs/swagger";
import { AUTH_CONFIG, type AuthConfig } from "./auth.config";
import { AccessTokenGuard } from "./access-token.guard";
import type { AuthHttpRequest, AuthHttpResponse, AuthPrincipal } from "./auth.types";
import { AuthService, type ForgotPasswordResult } from "./auth.service";
import { clearAuthCookies, readAccessToken, readRefreshToken, setAuthCookies } from "./cookies";
import { CurrentUser } from "./current-user.decorator";

@ApiTags("Authentification")
@ApiCookieAuth("session")
@ApiUnauthorizedResponse({ description: "Authentification requise ou invalide." })
@Controller("auth")
export class AuthController {
  constructor(
    private readonly service: AuthService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
  ) {}

  @Post("login")
  @HttpCode(200)
  @ApiOperation({ summary: "Vérifier le mot de passe et envoyer un code OTP" })
  @ApiOkResponse({ description: "Code OTP envoyé sur le canal configuré." })
  @ApiForbiddenResponse({ description: "Compte désactivé ou rôle invalide." })
  login(@Body() body: unknown, @Req() request: AuthHttpRequest): Promise<OtpChallenge> {
    return this.service.login(parseBody(loginSchema, body), metadata(request));
  }

  @Post("otp/verify")
  @HttpCode(200)
  @ApiOperation({ summary: "Valider le code OTP et ouvrir la session" })
  @ApiOkResponse({ description: "Session ouverte et cookies de session émis." })
  async verifyOtp(
    @Body() body: unknown,
    @Req() request: AuthHttpRequest,
    @Res({ passthrough: true }) response: AuthHttpResponse,
  ): Promise<AuthSession> {
    const result = await this.service.verifyOtp(
      parseBody(otpVerifySchema, body),
      metadata(request),
    );
    setAuthCookies(response, result.tokens, this.config);
    return result.session;
  }

  @Post("otp/resend")
  @HttpCode(200)
  @ApiOperation({ summary: "Renvoyer un code OTP" })
  @ApiOkResponse({ description: "Nouveau code OTP envoyé." })
  resendOtp(@Body() body: unknown, @Req() request: AuthHttpRequest): Promise<OtpChallenge> {
    return this.service.resendOtp(parseBody(otpResendSchema, body), metadata(request));
  }

  @Post("refresh")
  @HttpCode(200)
  @ApiOperation({ summary: "Renouveler la session avec le jeton de rafraîchissement" })
  @ApiOkResponse({ description: "Nouveaux cookies de session émis." })
  async refresh(
    @Req() request: AuthHttpRequest,
    @Res({ passthrough: true }) response: AuthHttpResponse,
  ): Promise<AuthSession> {
    const result = await this.service.refresh(readRefreshToken(request), metadata(request));
    setAuthCookies(response, result.tokens, this.config);
    return result.session;
  }

  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ summary: "Révoquer la session et effacer les cookies" })
  @ApiNoContentResponse({ description: "Session révoquée." })
  async logout(
    @Req() request: AuthHttpRequest,
    @Res({ passthrough: true }) response: AuthHttpResponse,
  ): Promise<void> {
    await this.service.logout(
      readRefreshToken(request),
      readAccessToken(request),
      metadata(request),
    );
    clearAuthCookies(response, this.config);
  }

  @Get("me")
  @UseGuards(AccessTokenGuard)
  @ApiOperation({ summary: "Retourner le profil authentifié" })
  @ApiOkResponse({ description: "Profil et état du mot de passe." })
  me(@CurrentUser() principal: AuthPrincipal): AuthMe {
    return this.service.me(principal);
  }

  @Post("password/forgot")
  @HttpCode(202)
  @ApiOperation({ summary: "Demander un lien de réinitialisation du mot de passe" })
  @ApiOkResponse({ description: "Demande prise en compte." })
  forgotPassword(@Body() body: unknown): Promise<ForgotPasswordResult> {
    return this.service.forgotPassword(parseBody(forgotPasswordSchema, body));
  }

  @Post("password/reset")
  @HttpCode(204)
  @ApiOperation({ summary: "Réinitialiser le mot de passe avec un jeton" })
  @ApiNoContentResponse({ description: "Mot de passe réinitialisé et sessions révoquées." })
  async resetPassword(@Body() body: unknown): Promise<void> {
    await this.service.resetPassword(parseBody(resetPasswordSchema, body));
  }

  @Post("password/change")
  @UseGuards(AccessTokenGuard)
  @HttpCode(204)
  @ApiOperation({ summary: "Changer le mot de passe du compte connecté" })
  @ApiNoContentResponse({ description: "Mot de passe mis à jour." })
  @ApiUnprocessableEntityResponse({ description: "Mot de passe actuel incorrect." })
  async changePassword(
    @CurrentUser() principal: AuthPrincipal,
    @Body() body: unknown,
  ): Promise<void> {
    await this.service.changePassword(
      principal,
      parseBody<ChangePasswordInput>(changePasswordSchema, body),
    );
  }
}

type SafeSchema<T> = {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: unknown } };
};

function parseBody<T>(schema: SafeSchema<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new UnprocessableEntityException({
      code: "AUTH_INVALID_REQUEST",
      message: "Les paramètres de la demande sont invalides.",
      details: result.error.issues,
    });
  }
  return result.data;
}

function metadata(request: AuthHttpRequest): { ipAddress?: string; userAgent?: string } {
  return {
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  };
}

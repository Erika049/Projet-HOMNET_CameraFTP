import { Body, Controller, Get, HttpCode, Inject, Post, Query, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  loginRequestSchema,
  otpResendSchema,
  otpVerifySchema,
  passwordChangeSchema,
  passwordForgotSchema,
  passwordForgotVerifySchema,
  passwordResetSchema,
  type OtpChallengeResponse,
  type SessionUser,
} from "@camera-ftp/shared";
import type { CookieOptions, Request, Response } from "express";
import type { z } from "zod";
import { ReqMeta, type RequestMeta } from "../../common/request-meta";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { AllowPendingPasswordChange, type AuthUser, CurrentUser, Public } from "./auth.decorators";
import { AuthService } from "./auth.service";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "./guards/auth.guards";
import { PasswordResetService, type ResetTokenInfo } from "./password-reset.service";
import { type IssuedSession, TokenService } from "./token.service";

const REFRESH_PATH = "/api/v1/auth";

@ApiTags("Authentification")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly resets: PasswordResetService,
    private readonly tokens: TokenService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  @ApiOperation({
    summary: "Étape 1 : identifiant et mot de passe, puis envoi du code OTP (public)",
  })
  login(
    @Body(new ZodValidationPipe(loginRequestSchema)) body: z.output<typeof loginRequestSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OtpChallengeResponse> {
    return this.auth.login(body, meta);
  }

  @Public()
  @Post("otp/verify")
  @HttpCode(200)
  @ApiOperation({ summary: "Étape 2 : validation du code OTP et ouverture de la session (public)" })
  async verifyOtp(
    @Body(new ZodValidationPipe(otpVerifySchema)) body: z.output<typeof otpVerifySchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const { session, user } = await this.auth.verifyOtp(body.challengeId, body.code, meta);
    this.setSessionCookies(res, session);
    return user;
  }

  @Public()
  @Post("otp/resend")
  @HttpCode(200)
  @ApiOperation({ summary: "Renvoi du code (après 2 minutes), éventuellement par SMS (public)" })
  resendOtp(
    @Body(new ZodValidationPipe(otpResendSchema)) body: z.output<typeof otpResendSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OtpChallengeResponse> {
    return this.auth.resendOtp(body.challengeId, body.channel, meta);
  }

  @Public()
  @Post("refresh")
  @HttpCode(200)
  @ApiOperation({
    summary: "Renouvelle la session à partir du cookie de rafraîchissement (rotation)",
  })
  async refresh(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ ok: true }> {
    try {
      const session = await this.auth.refresh(this.refreshCookie(req), meta);
      this.setSessionCookies(res, session);
      return { ok: true };
    } catch (error) {
      this.clearSessionCookies(res);
      throw error;
    }
  }

  @Public()
  @Post("logout")
  @HttpCode(204)
  @ApiOperation({ summary: "Ferme la session de cet appareil" })
  async logout(
    @Req() req: Request,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const accessToken = (req.cookies as Record<string, string | undefined> | undefined)?.[
      ACCESS_COOKIE
    ];
    const claims = accessToken ? this.tokens.verifyAccess(accessToken) : null;
    await this.auth.logout(claims?.sub ?? null, this.refreshCookie(req), meta);
    this.clearSessionCookies(res);
  }

  @Get("me")
  @AllowPendingPasswordChange()
  @ApiOperation({ summary: "Utilisateur connecté, son rôle et ses permissions" })
  me(@CurrentUser() user: AuthUser): Promise<SessionUser> {
    return this.auth.me(user);
  }

  @Post("password/change")
  @HttpCode(200)
  @AllowPendingPasswordChange()
  @ApiOperation({
    summary: "Changement de mot de passe (obligatoire après un mot de passe temporaire)",
  })
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(passwordChangeSchema)) body: z.output<typeof passwordChangeSchema>,
    @ReqMeta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionUser> {
    const session = await this.auth.changePassword(
      user,
      body.currentPassword,
      body.newPassword,
      meta,
    );
    this.setSessionCookies(res, session);
    return this.auth.me(user);
  }

  // --- Mot de passe oublié ---------------------------------------------------

  @Public()
  @Post("password/forgot")
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Envoie un code de réinitialisation (10 min). Réponse identique si le compte n'existe pas.",
  })
  forgot(
    @Body(new ZodValidationPipe(passwordForgotSchema)) body: z.output<typeof passwordForgotSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<OtpChallengeResponse> {
    return this.resets.forgot(body.identifier, body.channel, meta);
  }

  @Public()
  @Post("password/forgot/resend")
  @HttpCode(200)
  forgotResend(
    @Body(new ZodValidationPipe(otpResendSchema)) body: z.output<typeof otpResendSchema>,
  ): Promise<OtpChallengeResponse> {
    return this.resets.resendForgot(body.challengeId, body.channel);
  }

  @Public()
  @Post("password/forgot/verify")
  @HttpCode(200)
  @ApiOperation({
    summary: "Valide le code et délivre un jeton de réinitialisation à usage unique",
  })
  forgotVerify(
    @Body(new ZodValidationPipe(passwordForgotVerifySchema))
    body: z.output<typeof passwordForgotVerifySchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ token: string; expiresAt: string }> {
    return this.resets.verifyForgotCode(body.challengeId, body.code, meta);
  }

  @Public()
  @Get("password/reset")
  @ApiOperation({
    summary: "Vérifie un lien de réinitialisation ou d'activation avant d'afficher le formulaire",
  })
  inspect(@Query("token") token: string): Promise<ResetTokenInfo> {
    return this.resets.inspect(token ?? "");
  }

  @Public()
  @Post("password/reset")
  @HttpCode(200)
  @ApiOperation({ summary: "Définit le nouveau mot de passe et ferme toutes les sessions" })
  reset(
    @Body(new ZodValidationPipe(passwordResetSchema)) body: z.output<typeof passwordResetSchema>,
    @ReqMeta() meta: RequestMeta,
  ): Promise<{ login: string; changedAt: string; sessionsClosed: number }> {
    return this.resets.completeReset(body.token, body.newPassword, meta);
  }

  // --- Cookies ---------------------------------------------------------------

  private cookieBase(): CookieOptions {
    const domain =
      this.config.COOKIE_DOMAIN && this.config.COOKIE_DOMAIN !== "localhost"
        ? this.config.COOKIE_DOMAIN
        : undefined;
    return { httpOnly: true, secure: this.config.COOKIE_SECURE, sameSite: "strict", domain };
  }

  private setSessionCookies(res: Response, session: IssuedSession): void {
    const persistent = session.rememberMe ? { expires: session.refreshExpiresAt } : {};
    res.cookie(ACCESS_COOKIE, session.accessToken, {
      ...this.cookieBase(),
      path: "/api",
      ...persistent,
    });
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      ...this.cookieBase(),
      path: REFRESH_PATH,
      ...persistent,
    });
  }

  private clearSessionCookies(res: Response): void {
    res.clearCookie(ACCESS_COOKIE, { ...this.cookieBase(), path: "/api" });
    res.clearCookie(REFRESH_COOKIE, { ...this.cookieBase(), path: REFRESH_PATH });
  }

  private refreshCookie(req: Request): string | undefined {
    return (req.cookies as Record<string, string | undefined> | undefined)?.[REFRESH_COOKIE];
  }
}

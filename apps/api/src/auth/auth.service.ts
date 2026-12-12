import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  AUTH_ROLES,
  type AuthMe,
  type AuthRole,
  type AuthSession,
  type AuthUser,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type LoginInput,
  type OtpChallenge,
  type OtpResendInput,
  type OtpVerifyInput,
  type ResetPasswordInput,
} from "@camera-ftp/shared";
import { AUTH_CONFIG, type AuthConfig } from "./auth.config";
import { AuthCacheService, type OtpRecord } from "./auth-cache.service";
import { AuthNotifier } from "./auth.notifier";
import { AuthRepository, type AuthUserRecord } from "./auth.repository";
import type { AuthPrincipal, AuthRequestMeta } from "./auth.types";
import { PasswordService } from "./password.service";
import { TokenService } from "./token.service";

export type AuthTokensResult = {
  session: AuthSession;
  tokens: {
    accessToken: string;
    refreshToken: string;
    accessMaxAgeSeconds: number;
    refreshMaxAgeSeconds: number;
  };
};

export type ForgotPasswordResult = {
  message: string;
  debugToken?: string;
};

type AuthEventUser = Pick<AuthUserRecord, "id" | "clientId">;

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly cache: AuthCacheService,
    private readonly notifier: AuthNotifier,
  ) {}

  async login(input: LoginInput, meta: AuthRequestMeta): Promise<OtpChallenge> {
    const user = await this.repository.findUserByLogin(input.login);
    const passwordValid = user
      ? await this.passwords.verify(user.passwordHash, input.password)
      : false;

    if (!user || !passwordValid || !this.isActive(user)) {
      await this.record("login_failed", false, user, meta);
      throw new UnauthorizedException({
        code: "AUTH_INVALID_CREDENTIALS",
        message: "Identifiant ou mot de passe incorrect.",
      });
    }

    return this.sendOtp(user, meta, "whatsapp");
  }

  async verifyOtp(input: OtpVerifyInput, meta: AuthRequestMeta): Promise<AuthTokensResult> {
    const otp = await this.cache.getOtp(input.challengeId);
    if (!otp) throw this.otpExpired();

    const now = Date.now();
    if (now > otp.expiresAt) {
      await this.cache.deleteOtp(input.challengeId).catch(() => undefined);
      throw this.otpExpired();
    }

    if (!this.tokens.matchesOtp(input.challengeId, input.code, otp.codeHash)) {
      await this.handleInvalidOtp(input.challengeId, otp, now);
    }

    const user = await this.repository.findUserById(otp.userId);
    if (!user) {
      await this.cache.deleteOtp(input.challengeId).catch(() => undefined);
      throw this.otpExpired();
    }

    if (!this.isActive(user)) {
      await this.cache.deleteOtp(input.challengeId).catch(() => undefined);
      throw new ForbiddenException({
        code: "AUTH_ACCOUNT_INACTIVE",
        message: "Ce compte est désactivé.",
      });
    }

    await this.cache.deleteOtp(input.challengeId);
    return this.issueTokens(user, meta);
  }

  async resendOtp(input: OtpResendInput, meta: AuthRequestMeta): Promise<OtpChallenge> {
    const otp = await this.cache.getOtp(input.challengeId);
    if (!otp) throw this.otpExpired();

    const now = Date.now();
    if (now < otp.resendAt) {
      throw new HttpException(
        {
          code: "AUTH_OTP_RESEND_TOO_SOON",
          message: "Un nouveau code ne peut pas encore être demandé.",
          retryAfterSeconds: Math.ceil((otp.resendAt - now) / 1_000),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.repository.findUserById(otp.userId);
    if (!user || !this.isActive(user)) {
      throw new ForbiddenException({
        code: "AUTH_ACCOUNT_INACTIVE",
        message: "Ce compte est désactivé.",
      });
    }

    return this.sendOtp(user, meta, input.channel ?? otp.channel, input.challengeId);
  }

  async refresh(refreshToken: string | null, meta: AuthRequestMeta): Promise<AuthTokensResult> {
    if (!refreshToken) throw this.sessionInvalid();

    const session = await this.repository.findActiveSessionByRefreshHash(
      this.tokens.hashToken(refreshToken),
    );
    if (!session || !this.isActive(session.user)) throw this.sessionInvalid();

    const refreshMaxAgeSeconds = Math.floor((session.expiresAt.getTime() - Date.now()) / 1_000);
    if (refreshMaxAgeSeconds <= 0) throw this.sessionInvalid();

    const nextRefresh = this.tokens.createRefreshToken();
    await this.repository.rotateSession(session.id, nextRefresh.hash, meta);
    await this.record("session_refreshed", true, session.user, meta);

    return this.buildResult(session.user, session.id, nextRefresh.token, refreshMaxAgeSeconds);
  }

  async logout(
    refreshToken: string | null,
    accessToken: string | null,
    meta: AuthRequestMeta,
  ): Promise<void> {
    if (refreshToken) {
      const session = await this.repository.findActiveSessionByRefreshHash(
        this.tokens.hashToken(refreshToken),
      );
      if (session) {
        await this.repository.revokeSession(session.id);
        await this.record("logout", true, session.user, meta);
        return;
      }
    }

    if (!accessToken) return;
    const payload = this.tokens.verifyAccessToken(accessToken);
    if (!payload) return;
    await this.repository.revokeSession(payload.sessionId);
    await this.record("logout", true, { id: payload.userId, clientId: payload.clientId }, meta);
  }

  me(principal: AuthPrincipal): AuthMe {
    return {
      user: {
        id: principal.userId,
        login: principal.login,
        displayName: principal.displayName,
        role: principal.role,
        clientId: principal.clientId,
        mustChangePassword: principal.mustChangePassword,
      },
      requiresPasswordChange: principal.mustChangePassword,
    };
  }

  async forgotPassword(input: ForgotPasswordInput): Promise<ForgotPasswordResult> {
    const user = await this.repository.findUserByLogin(input.login);
    let debugToken: string | undefined;

    if (user && this.isActive(user) && user.email) {
      const reset = this.tokens.createResetToken();
      await this.cache.savePasswordReset(reset.hash, user.id, this.config.passwordResetTtlSeconds);
      await this.notifier.sendPasswordReset(user.email, reset.token).catch(() => undefined);
      await this.record("password_reset_requested", true, user);
      if (this.config.otpDebug) debugToken = reset.token;
    }

    return {
      message: "Si le compte existe, un lien de réinitialisation a été envoyé.",
      debugToken,
    };
  }

  async resetPassword(input: ResetPasswordInput): Promise<void> {
    const userId = await this.cache.consumePasswordReset(this.tokens.hashToken(input.token));
    if (!userId) throw this.passwordResetInvalid();

    const user = await this.repository.findUserById(userId);
    if (!user || !this.isActive(user)) throw this.passwordResetInvalid();

    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.repository.updatePassword(user.id, passwordHash);
    await this.repository.revokeAllSessions(user.id);
    await this.record("password_reset", true, user);
  }

  async changePassword(principal: AuthPrincipal, input: ChangePasswordInput): Promise<void> {
    const user = await this.repository.findUserById(principal.userId);
    if (!user) throw this.sessionInvalid();

    const valid = await this.passwords.verify(user.passwordHash, input.currentPassword);
    if (!valid) {
      throw new UnprocessableEntityException({
        code: "AUTH_PASSWORD_INVALID",
        message: "Le mot de passe actuel est incorrect.",
      });
    }

    const passwordHash = await this.passwords.hash(input.newPassword);
    await this.repository.updatePassword(user.id, passwordHash);
    await this.repository.revokeOtherSessions(user.id, principal.sessionId);
    await this.record("password_changed", true, user);
  }

  private async sendOtp(
    user: AuthUserRecord,
    meta: AuthRequestMeta,
    channel: OtpRecord["channel"],
    existingChallengeId?: string,
  ): Promise<OtpChallenge> {
    if (!user.phone) {
      throw new ServiceUnavailableException({
        code: "AUTH_OTP_UNAVAILABLE",
        message: "Aucun numéro de téléphone n'est configuré pour ce compte.",
      });
    }

    const challengeId = existingChallengeId ?? this.tokens.createChallengeId();
    const code = this.tokens.createOtpCode();
    const now = Date.now();
    const expiresAt = now + this.config.otpTtlSeconds * 1_000;
    const otp: OtpRecord = {
      userId: user.id,
      codeHash: this.tokens.hashOtp(challengeId, code),
      channel,
      destination: user.phone,
      attempts: 0,
      createdAt: now,
      expiresAt,
      resendAt: now + this.config.otpResendDelaySeconds * 1_000,
    };

    try {
      await this.cache.saveOtp(challengeId, otp, this.config.otpTtlSeconds);
      await this.notifier.sendOtp(channel, user.phone, code);
    } catch {
      throw new ServiceUnavailableException({
        code: "AUTH_OTP_UNAVAILABLE",
        message: "Le code de vérification n'a pas pu être envoyé.",
      });
    }

    await this.record("login_otp_sent", true, user, meta);

    return {
      challengeId,
      channel,
      destination: maskDestination(user.phone),
      expiresAt: new Date(expiresAt).toISOString(),
      resendAfterSeconds: this.config.otpResendDelaySeconds,
      attemptsLeft: this.config.otpMaxAttempts,
      ...(this.config.otpDebug ? { debugCode: code } : {}),
    };
  }

  private async handleInvalidOtp(challengeId: string, otp: OtpRecord, now: number): Promise<never> {
    const attempts = otp.attempts + 1;
    const attemptsLeft = Math.max(0, this.config.otpMaxAttempts - attempts);

    if (attemptsLeft <= 0) {
      await this.cache.deleteOtp(challengeId).catch(() => undefined);
      await this.record("otp_failed", false, { id: otp.userId, clientId: null });
      throw new HttpException(
        {
          code: "AUTH_OTP_TOO_MANY_ATTEMPTS",
          message: "Trop de tentatives incorrectes. Demandez un nouveau code.",
          attemptsLeft: 0,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const ttlSeconds = Math.ceil((otp.expiresAt - now) / 1_000);
    await this.cache.saveOtp(challengeId, { ...otp, attempts }, ttlSeconds);
    await this.record("otp_failed", false, { id: otp.userId, clientId: null });

    throw new UnauthorizedException({
      code: "AUTH_OTP_INVALID",
      message: "Le code de vérification est incorrect.",
      attemptsLeft,
    });
  }

  private async issueTokens(
    user: AuthUserRecord,
    meta: AuthRequestMeta,
  ): Promise<AuthTokensResult> {
    const refresh = this.tokens.createRefreshToken();
    const session = await this.repository.createSession({
      userId: user.id,
      refreshTokenHash: refresh.hash,
      expiresAt: new Date(Date.now() + this.config.refreshTtlSeconds * 1_000),
      meta,
    });

    await this.repository.markLogin(user.id);
    await this.record("otp_verified", true, user, meta);

    return this.buildResult(user, session.id, refresh.token, this.config.refreshTtlSeconds);
  }

  private buildResult(
    user: AuthUserRecord,
    sessionId: string,
    refreshToken: string,
    refreshMaxAgeSeconds: number,
  ): AuthTokensResult {
    const accessToken = this.tokens.signAccessToken({
      userId: user.id,
      sessionId,
      role: toAuthRole(user.role.code),
      clientId: user.clientId,
      mustChangePassword: user.mustChangePassword,
    });

    return {
      session: {
        user: toAuthUser(user),
        requiresPasswordChange: user.mustChangePassword,
        authenticatedAt: new Date().toISOString(),
      },
      tokens: {
        accessToken,
        refreshToken,
        accessMaxAgeSeconds: this.config.accessTtlSeconds,
        refreshMaxAgeSeconds,
      },
    };
  }

  private isActive(user: AuthUserRecord): boolean {
    if (user.status !== "actif") return false;
    if (user.role.code === "client" && user.client?.status !== "actif") return false;
    return true;
  }

  private async record(
    type: string,
    success: boolean,
    user?: AuthEventUser | null,
    meta?: AuthRequestMeta,
  ): Promise<void> {
    await this.repository
      .recordEvent({
        type,
        success,
        userId: user?.id ?? null,
        clientId: user?.clientId ?? null,
        meta,
      })
      .catch(() => undefined);
  }

  private otpExpired(): UnauthorizedException {
    return new UnauthorizedException({
      code: "AUTH_OTP_EXPIRED",
      message: "Le code de vérification a expiré. Demandez un nouveau code.",
    });
  }

  private sessionInvalid(): UnauthorizedException {
    return new UnauthorizedException({
      code: "AUTH_SESSION_INVALID",
      message: "Votre session a expiré. Reconnectez-vous.",
    });
  }

  private passwordResetInvalid(): BadRequestException {
    return new BadRequestException({
      code: "AUTH_PASSWORD_RESET_INVALID",
      message: "Le lien de réinitialisation est invalide ou expiré.",
    });
  }
}

function toAuthUser(user: AuthUserRecord): AuthUser {
  return {
    id: user.id,
    login: user.login,
    displayName: user.displayName,
    role: toAuthRole(user.role.code),
    clientId: user.clientId,
    mustChangePassword: user.mustChangePassword,
  };
}

function toAuthRole(code: string): AuthRole {
  if (!(AUTH_ROLES as readonly string[]).includes(code)) {
    throw new ForbiddenException({
      code: "AUTH_ROLE_INVALID",
      message: "Le rôle du compte est invalide.",
    });
  }
  return code as AuthRole;
}

function maskDestination(destination: string): string {
  if (destination.includes("@")) {
    const [local, domain] = destination.split("@");
    if (!local || !domain) return "•••";
    return `${local.slice(0, 1)}•••@${domain}`;
  }

  const digits = destination.replace(/\D/g, "");
  if (digits.length < 4) return "•••";
  return `${destination.slice(0, 4)} ••• •• ${digits.slice(-2)}`;
}

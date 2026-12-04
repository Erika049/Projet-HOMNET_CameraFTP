import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  type LoginRequest,
  type OtpChallengeResponse,
  type OtpChannel,
  ROLE_PERMISSIONS,
  type SessionUser,
} from "@camera-ftp/shared";
import { AppException, forbidden, tooMany, unauthorized, unprocessable } from "../../common/errors";
import { RedisService } from "../../common/redis/redis.service";
import type { RequestMeta } from "../../common/request-meta";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { PrismaService } from "../../database/prisma.service";
import { AuditService, UNKNOWN_ACTOR } from "../audit/audit.service";
import { MessagingError } from "../notifications/providers/messaging.provider";
import { NotificationsService } from "../notifications/notifications.service";
import { actorOf, type AuthUser } from "./auth.decorators";
import { OtpService } from "./otp.service";
import { PasswordService } from "./password.service";
import { SessionStateService } from "./session-state.service";
import { type IssuedSession, TokenService } from "./token.service";

const CHANNEL_LABEL: Record<OtpChannel, string> = { WHATSAPP: "WhatsApp", SMS: "SMS" };

/**
 * Connexion en deux étapes (IAM-04, IAM-05, IAM-09, REC-011) :
 * 1. identifiant + mot de passe → envoi d'un OTP (WhatsApp, puis SMS en secours) ;
 * 2. OTP valide → ouverture de la session. Aucune session n'existe avant l'étape 2.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly passwords: PasswordService,
    private readonly otp: OtpService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionStateService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async login(input: LoginRequest, meta: RequestMeta): Promise<OtpChallengeResponse> {
    const login = input.login.trim().toLowerCase();
    const failKey = `auth:fail:${login}`;
    const failures = Number((await this.redis.client.get(failKey)) ?? 0);
    if (failures >= this.config.LOGIN_MAX_FAILURES) {
      await this.audit.recordSafely({
        action: "auth.login.blocked",
        actor: UNKNOWN_ACTOR,
        meta,
        result: "FAILURE",
        target: { type: "login", label: `Identifiant « ${login} »` },
      });
      throw tooMany(
        "LOGIN_TEMPORARILY_BLOCKED",
        `Trop de tentatives de connexion. Réessayez dans ${this.config.LOGIN_FAILURE_WINDOW_MINUTES} minutes ou contactez le support HOMNET.`,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { login }, include: { client: true } });
    const passwordOk = await this.passwords.verify(user?.passwordHash ?? null, input.password);

    if (!user || !passwordOk) {
      const count = await this.redis.incrementWindow(
        failKey,
        this.config.LOGIN_FAILURE_WINDOW_MINUTES * 60,
      );
      await this.audit.recordSafely({
        action: "auth.login.failed",
        actor: user ? { userId: user.id, role: user.role, label: user.displayName } : UNKNOWN_ACTOR,
        meta,
        result: "FAILURE",
        target: { type: "login", label: `Identifiant « ${login} »` },
        clientId: user?.clientId ?? null,
        reason: user ? "Mot de passe incorrect" : "Identifiant inconnu",
        metadata: { failuresInWindow: count },
      });
      throw unauthorized("INVALID_CREDENTIALS", "Identifiant ou mot de passe incorrect.");
    }

    if (
      !SessionStateService.canAccess({
        status: user.status,
        role: user.role,
        clientStatus: user.client?.status ?? null,
      })
    ) {
      await this.audit.recordSafely({
        action: "auth.login.failed",
        actor: { userId: user.id, role: user.role, label: user.displayName },
        meta,
        result: "FAILURE",
        target: { type: "user", id: user.id, label: user.login },
        clientId: user.clientId,
        reason: "Compte désactivé ou résilié",
      });
      throw forbidden("ACCOUNT_DISABLED", "Ce compte est désactivé. Contactez le support HOMNET.");
    }

    if (!user.phone) {
      throw unprocessable(
        "OTP_UNAVAILABLE",
        "Aucun numéro n'est associé à ce compte pour recevoir le code. Contactez le support HOMNET.",
      );
    }

    let challenge: OtpChallengeResponse;
    try {
      challenge = await this.otp.create({
        purpose: "login",
        userId: user.id,
        clientId: user.clientId,
        phone: user.phone,
        preferred: "WHATSAPP",
        rememberMe: input.rememberMe ?? false,
      });
    } catch (error) {
      if (!(error instanceof MessagingError)) throw error;
      await this.audit.recordSafely({
        action: "auth.otp.send_failed",
        actor: { userId: user.id, role: user.role, label: user.displayName },
        meta,
        result: "FAILURE",
        target: { type: "user", id: user.id, label: user.login },
        clientId: user.clientId,
        reason: "WhatsApp et SMS indisponibles",
      });
      throw new AppException(
        "OTP_DELIVERY_FAILED",
        "Le code n'a pu être envoyé ni par WhatsApp ni par SMS. Contactez le support HOMNET pour récupérer l'accès à votre compte.",
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    await this.audit.recordSafely({
      action: challenge.fellBackToSms ? "auth.otp.fallback_sms" : "auth.otp.sent",
      actor: { userId: user.id, role: user.role, label: user.displayName },
      meta,
      target: { type: "user", id: user.id, label: user.login },
      clientId: user.clientId,
      metadata: { channel: challenge.channel },
    });
    return challenge;
  }

  async verifyOtp(
    challengeId: string,
    code: string,
    meta: RequestMeta,
  ): Promise<{ session: IssuedSession; user: SessionUser }> {
    const result = await this.otp.verify("login", challengeId, code);

    if (result.status === "expired") {
      throw unauthorized(
        "OTP_EXPIRED",
        "Ce code a expiré. Reconnectez-vous pour en recevoir un nouveau.",
      );
    }
    if (result.status === "invalid" || result.status === "exhausted") {
      const user = result.userId
        ? await this.prisma.user.findUnique({ where: { id: result.userId } })
        : null;
      const actor = user
        ? { userId: user.id, role: user.role, label: user.displayName }
        : UNKNOWN_ACTOR;
      await this.audit.recordSafely({
        action: result.status === "invalid" ? "auth.otp.failed" : "auth.otp.exhausted",
        actor,
        meta,
        result: "FAILURE",
        target: user ? { type: "user", id: user.id, label: user.login } : undefined,
        clientId: user?.clientId ?? null,
      });
      if (result.status === "exhausted") {
        throw tooMany(
          "OTP_EXHAUSTED",
          "Trop de codes incorrects. Reconnectez-vous pour recevoir un nouveau code.",
        );
      }
      const left = result.attemptsLeft;
      throw unauthorized(
        "OTP_INVALID",
        `Code incorrect. Il vous reste ${left} tentative${left > 1 ? "s" : ""}.`,
        { attemptsRemaining: left },
      );
    }

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: result.userId },
      include: { client: true },
    });
    if (
      !SessionStateService.canAccess({
        status: user.status,
        role: user.role,
        clientStatus: user.client?.status ?? null,
      })
    ) {
      throw forbidden("ACCOUNT_DISABLED", "Ce compte est désactivé. Contactez le support HOMNET.");
    }

    const session = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date(), lastOtpChannel: result.channel },
      });
      return this.tokens.openSession(user, result.rememberMe, meta, tx);
    });
    await this.redis.client.del(`auth:fail:${user.login}`);
    await this.audit.recordSafely({
      action: "auth.login.success",
      actor: { userId: user.id, role: user.role, label: user.displayName },
      meta,
      target: {
        type: "user",
        id: user.id,
        label: user.client ? `Espace client ${user.client.companyName}` : user.login,
      },
      clientId: user.clientId,
      metadata: { channel: result.channel, otpLabel: `OTP ${CHANNEL_LABEL[result.channel]}` },
    });
    return { session, user: this.toSessionUser(user, user.client?.companyName ?? null) };
  }

  async resendOtp(
    challengeId: string,
    channel: OtpChannel | undefined,
    meta: RequestMeta,
  ): Promise<OtpChallengeResponse> {
    let result;
    try {
      result = await this.otp.resend("login", challengeId, channel);
    } catch (error) {
      if (error instanceof MessagingError) {
        throw new AppException(
          "OTP_DELIVERY_FAILED",
          "Le code n'a pu être envoyé ni par WhatsApp ni par SMS. Contactez le support HOMNET.",
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw error;
    }
    if (result.status === "expired") {
      throw unauthorized(
        "OTP_EXPIRED",
        "Cette demande a expiré. Reconnectez-vous pour recevoir un nouveau code.",
      );
    }
    if (result.status === "too_early") {
      const seconds = Math.ceil((result.retryAt.getTime() - Date.now()) / 1000);
      throw tooMany(
        "OTP_RESEND_TOO_EARLY",
        `Vous pourrez demander un nouveau code dans ${seconds} s.`,
        {
          retryAt: result.retryAt.toISOString(),
        },
      );
    }
    if (result.status === "limit") {
      throw tooMany(
        "OTP_RESEND_LIMIT",
        "Nombre maximal de renvois atteint. Contactez le support HOMNET.",
      );
    }
    await this.audit.recordSafely({
      action:
        result.challenge.fellBackToSms || result.challenge.channel === "SMS"
          ? "auth.otp.fallback_sms"
          : "auth.otp.sent",
      actor: UNKNOWN_ACTOR,
      meta,
      metadata: { channel: result.challenge.channel, resend: true },
    });
    return result.challenge;
  }

  async refresh(refreshToken: string | undefined, meta: RequestMeta): Promise<IssuedSession> {
    if (!refreshToken) throw unauthorized("SESSION_EXPIRED", "Votre session a expiré.");
    const outcome = await this.tokens.rotate(refreshToken, meta);
    if (outcome.kind === "reused") {
      await this.audit.recordSafely({
        action: "auth.refresh.reuse_detected",
        actor: UNKNOWN_ACTOR,
        meta,
        result: "FAILURE",
        target: { type: "user", id: outcome.userId },
      });
      throw unauthorized(
        "SESSION_REVOKED",
        "Votre session a été fermée par sécurité. Veuillez vous reconnecter.",
      );
    }
    if (outcome.kind === "invalid")
      throw unauthorized("SESSION_EXPIRED", "Votre session a expiré.");

    const state = await this.sessions.get(outcome.userId);
    if (!state || !SessionStateService.canAccess(state)) {
      await this.tokens.revoke(outcome.refreshToken);
      throw unauthorized(
        "SESSION_REVOKED",
        "Votre session a été fermée. Veuillez vous reconnecter.",
      );
    }
    return {
      accessToken: this.tokens.signAccess(state.id, state.sessionVersion),
      refreshToken: outcome.refreshToken,
      refreshExpiresAt: outcome.refreshExpiresAt,
      rememberMe: outcome.rememberMe,
    };
  }

  async logout(
    accessUserId: string | null,
    refreshToken: string | undefined,
    meta: RequestMeta,
  ): Promise<void> {
    const refreshUserId = refreshToken ? await this.tokens.revoke(refreshToken) : null;
    const userId = accessUserId ?? refreshUserId;
    if (!userId) return;
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;
    await this.audit.recordSafely({
      action: "auth.logout",
      actor: { userId: user.id, role: user.role, label: user.displayName },
      meta,
      clientId: user.clientId,
    });
  }

  async me(user: AuthUser): Promise<SessionUser> {
    const full = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      include: { client: true },
    });
    return this.toSessionUser(full, full.client?.companyName ?? null);
  }

  /** Changement volontaire, ou obligatoire après un mot de passe temporaire. */
  async changePassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<IssuedSession> {
    const full = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!(await this.passwords.verify(full.passwordHash, currentPassword))) {
      throw unprocessable("INVALID_CURRENT_PASSWORD", "Le mot de passe actuel est incorrect.");
    }
    this.passwords.assertPolicy(newPassword);
    if (await this.passwords.verify(full.passwordHash, newPassword)) {
      throw unprocessable("PASSWORD_REUSED", "Choisissez un mot de passe différent de l'actuel.");
    }
    const hash = await this.passwords.hash(newPassword);
    const session = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: hash,
          mustChangePassword: false,
          passwordChangedAt: new Date(),
          sessionVersion: { increment: 1 },
        },
      });
      await this.tokens.revokeAllForUsers([user.id], tx);
      return this.tokens.openSession(updated, false, meta, tx);
    });
    await this.sessions.invalidate(user.id);
    await this.audit.record({
      action: "auth.password.changed",
      actor: actorOf(user),
      meta,
      target: { type: "user", id: user.id, label: user.login },
      clientId: user.clientId,
      metadata: { wasTemporary: full.mustChangePassword },
    });
    await this.notifications.notify({
      event: "account.password_changed",
      userIds: [user.id],
      payload: { login: user.login, when: formatDouala(new Date()) },
    });
    return session;
  }

  toSessionUser(
    user: {
      id: string;
      login: string;
      displayName: string;
      role: SessionUser["role"];
      clientId: string | null;
      mustChangePassword: boolean;
    },
    clientName: string | null,
  ): SessionUser {
    return {
      id: user.id,
      login: user.login,
      displayName: user.displayName,
      role: user.role,
      permissions: [...ROLE_PERMISSIONS[user.role]],
      clientId: user.clientId,
      clientName,
      mustChangePassword: user.mustChangePassword,
    };
  }
}

export function formatDouala(date: Date): string {
  return date
    .toLocaleString("fr-FR", { timeZone: "Africa/Douala", dateStyle: "short", timeStyle: "short" })
    .replace(" ", " à ");
}

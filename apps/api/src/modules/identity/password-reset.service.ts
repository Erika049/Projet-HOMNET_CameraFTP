import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type {
  AdminPasswordResetInput,
  AdminPasswordResetResult,
  OtpChallengeResponse,
  OtpChannel,
} from "@camera-ftp/shared";
import type { Prisma, ResetMethod, User } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { AppException, notFound, tooMany, unauthorized, unprocessable } from "../../common/errors";
import { RedisService } from "../../common/redis/redis.service";
import type { RequestMeta } from "../../common/request-meta";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { PrismaService } from "../../database/prisma.service";
import { type AuditActor, AuditService, UNKNOWN_ACTOR } from "../audit/audit.service";
import { MessagingError } from "../notifications/providers/messaging.provider";
import { maskPhone, NotificationsService } from "../notifications/notifications.service";
import { formatDouala } from "./auth.service";
import { OtpService } from "./otp.service";
import { PasswordService } from "./password.service";
import { SessionStateService } from "./session-state.service";
import { sha256, TokenService } from "./token.service";

/** Durée de validité du lien d'activation envoyé à la création d'un compte. */
export const ACTIVATION_TTL_HOURS = 72;
const FORGOT_LIMIT_PER_HOUR = 5;

export interface ResetTokenInfo {
  valid: boolean;
  kind: ResetMethod | null;
  login: string | null;
  expiresAt: string | null;
}

/**
 * Réinitialisation et récupération du mot de passe (IAM-06, §5.5, PC-6) :
 * - libre-service : identifiant → code à 6 chiffres (10 min) par WhatsApp ou SMS → nouveau mot de passe ;
 * - par l'administrateur ou le support (3e niveau) : lien à usage unique (30 min) ou mot de passe
 *   temporaire à changer à la prochaine connexion, après vérification de l'identité.
 * Toute réinitialisation ferme les sessions ouvertes, est auditée et notifiée.
 */
@Injectable()
export class PasswordResetService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly otp: OtpService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionStateService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // -------------------------------------------------------------------------
  // Libre-service (écran « Mot de passe oublié »)
  // -------------------------------------------------------------------------

  async forgot(
    identifier: string,
    channel: OtpChannel,
    meta: RequestMeta,
  ): Promise<OtpChallengeResponse> {
    const id = identifier.trim().toLowerCase();
    const count = await this.redis.incrementWindow(`auth:forgot:${id}`, 3600);
    const ipCount = meta.ip
      ? await this.redis.incrementWindow(`auth:forgot-ip:${meta.ip}`, 3600)
      : 0;
    if (count > FORGOT_LIMIT_PER_HOUR || ipCount > FORGOT_LIMIT_PER_HOUR * 4) {
      throw tooMany(
        "FORGOT_TOO_MANY",
        "Trop de demandes. Réessayez dans une heure ou contactez le support HOMNET.",
      );
    }

    const user = await this.prisma.user.findFirst({
      where: { OR: [{ login: id }, { email: id }] },
      include: { client: { select: { status: true } } },
    });
    const eligible =
      user &&
      user.phone &&
      SessionStateService.canAccess({
        status: user.status,
        role: user.role,
        clientStatus: user.client?.status ?? null,
      });

    await this.audit.recordSafely({
      action: "auth.password.forgot_requested",
      actor: user ? { userId: user.id, role: user.role, label: user.fullName } : UNKNOWN_ACTOR,
      meta,
      result: eligible ? "SUCCESS" : "FAILURE",
      target: { type: "login", label: `Identifiant « ${id} »` },
      clientId: user?.clientId ?? null,
      reason: eligible ? null : "Compte introuvable, inactif ou sans numéro",
      metadata: { channel },
    });

    try {
      // Réponse identique que le compte existe ou non : aucune énumération des identifiants.
      return await this.otp.create({
        purpose: "password_reset",
        userId: eligible ? user.id : null,
        clientId: eligible ? user.clientId : null,
        phone: eligible ? user.phone : null,
        preferred: channel,
      });
    } catch (error) {
      if (error instanceof MessagingError) {
        throw new AppException(
          "OTP_DELIVERY_FAILED",
          "Le code n'a pu être envoyé. Contactez le support HOMNET pour récupérer l'accès à votre compte.",
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw error;
    }
  }

  async resendForgot(
    challengeId: string,
    channel: OtpChannel | undefined,
  ): Promise<OtpChallengeResponse> {
    const result = await this.otp
      .resend("password_reset", challengeId, channel)
      .catch((error: unknown) => {
        if (error instanceof MessagingError) {
          throw new AppException(
            "OTP_DELIVERY_FAILED",
            "Le code n'a pu être envoyé. Contactez le support HOMNET.",
            HttpStatus.SERVICE_UNAVAILABLE,
          );
        }
        throw error;
      });
    if (result.status === "ok") return result.challenge;
    if (result.status === "too_early") {
      const seconds = Math.ceil((result.retryAt.getTime() - Date.now()) / 1000);
      throw tooMany(
        "OTP_RESEND_TOO_EARLY",
        `Vous pourrez demander un nouveau code dans ${seconds} s.`,
        { retryAt: result.retryAt.toISOString() },
      );
    }
    if (result.status === "limit")
      throw tooMany(
        "OTP_RESEND_LIMIT",
        "Nombre maximal de renvois atteint. Contactez le support HOMNET.",
      );
    throw unauthorized("OTP_EXPIRED", "Cette demande a expiré. Recommencez.");
  }

  /** Code valide → jeton de réinitialisation à usage unique, valable le temps restant du code. */
  async verifyForgotCode(
    challengeId: string,
    code: string,
    meta: RequestMeta,
  ): Promise<{ token: string; expiresAt: string }> {
    const result = await this.otp.verify("password_reset", challengeId, code);
    if (result.status === "expired")
      throw unauthorized("OTP_EXPIRED", "Ce code a expiré. Recommencez la demande.");
    if (result.status === "invalid" || result.status === "exhausted") {
      await this.audit.recordSafely({
        action: "auth.password.forgot_code_failed",
        actor: result.userId
          ? { userId: result.userId, role: null, label: "Utilisateur" }
          : UNKNOWN_ACTOR,
        meta,
        result: "FAILURE",
        target: result.userId ? { type: "user", id: result.userId } : undefined,
      });
      if (result.status === "exhausted") {
        throw tooMany("OTP_EXHAUSTED", "Trop de codes incorrects. Recommencez la demande.");
      }
      const left = result.attemptsLeft;
      throw unauthorized(
        "OTP_INVALID",
        `Code incorrect. Il vous reste ${left} tentative${left > 1 ? "s" : ""}.`,
        {
          attemptsRemaining: left,
        },
      );
    }
    const expiresAt = new Date(Date.now() + this.config.PASSWORD_RESET_CODE_TTL_SECONDS * 1000);
    const token = await this.createToken(result.userId, "SELF_SERVICE", expiresAt, null);
    return { token, expiresAt: expiresAt.toISOString() };
  }

  // -------------------------------------------------------------------------
  // Jetons (lien d'activation, lien administrateur, jeton libre-service)
  // -------------------------------------------------------------------------

  async inspect(token: string): Promise<ResetTokenInfo> {
    const row = await this.findUsable(token);
    if (!row) return { valid: false, kind: null, login: null, expiresAt: null };
    return {
      valid: true,
      kind: row.method,
      login: row.user.login,
      expiresAt: row.expiresAt.toISOString(),
    };
  }

  async completeReset(
    token: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<{ login: string; changedAt: string; sessionsClosed: number }> {
    this.passwords.assertPolicy(newPassword);
    const row = await this.findUsable(token);
    if (!row) {
      throw unauthorized(
        "RESET_TOKEN_INVALID",
        "Ce lien n'est plus valable. Demandez une nouvelle réinitialisation.",
      );
    }
    const hash = await this.passwords.hash(newPassword);
    const now = new Date();

    const sessionsClosed = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null, revokedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw unauthorized(
          "RESET_TOKEN_INVALID",
          "Ce lien n'est plus valable. Demandez une nouvelle réinitialisation.",
        );
      }
      await tx.passwordResetToken.updateMany({
        where: { userId: row.userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.user.update({
        where: { id: row.userId },
        data: {
          passwordHash: hash,
          mustChangePassword: false,
          passwordChangedAt: now,
          sessionVersion: { increment: 1 },
        },
      });
      return this.tokens.revokeAllForUsers([row.userId], tx);
    });

    await this.sessions.invalidate(row.userId);
    await this.audit.record({
      action: "auth.password.reset",
      actor: { userId: row.user.id, role: row.user.role, label: row.user.fullName },
      meta,
      target: { type: "user", id: row.user.id, label: row.user.login },
      clientId: row.user.clientId,
      metadata: { via: row.method, sessionsClosed },
    });
    if (row.method !== "ACTIVATION") {
      await this.notifications.notify({
        event: "account.password_changed",
        userIds: [row.userId],
        payload: { login: row.user.login, when: formatDouala(now) },
      });
    }
    return { login: row.user.login, changedAt: now.toISOString(), sessionsClosed };
  }

  /** Lien d'activation envoyé à la création d'un compte client (IAM-02). */
  async createActivationLink(
    user: Pick<User, "id">,
    tx?: Prisma.TransactionClient,
  ): Promise<{ link: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + ACTIVATION_TTL_HOURS * 3_600_000);
    const token = await this.createToken(user.id, "ACTIVATION", expiresAt, null, tx);
    return { link: this.linkFor(token), expiresAt };
  }

  // -------------------------------------------------------------------------
  // Réinitialisation par HOMNET (écran « Réinitialiser le mot de passe »)
  // -------------------------------------------------------------------------

  async adminReset(
    actor: AuditActor,
    userId: string,
    input: AdminPasswordResetInput,
    meta: RequestMeta,
  ): Promise<AdminPasswordResetResult> {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { client: true },
    });
    if (!target) throw notFound("USER_NOT_FOUND", "Compte introuvable.");
    if (target.status !== "ACTIVE") {
      throw unprocessable(
        "ACCOUNT_DISABLED",
        "Ce compte est désactivé : réactivez-le avant de réinitialiser son mot de passe.",
      );
    }

    const phone = input.newPhone ?? target.phone;
    const email = input.newEmail ?? target.email;
    if (input.method === "LINK" && !phone && !email) {
      throw unprocessable(
        "NO_CONTACT",
        "Aucune coordonnée pour envoyer le lien : renseignez un numéro WhatsApp ou un e-mail.",
      );
    }
    const now = new Date();
    const linkExpiresAt = new Date(
      now.getTime() + this.config.PASSWORD_RESET_LINK_TTL_MINUTES * 60_000,
    );
    const temporaryPassword =
      input.method === "TEMPORARY_PASSWORD" ? this.passwords.generateTemporary() : null;
    const temporaryHash = temporaryPassword ? await this.passwords.hash(temporaryPassword) : null;
    const contactChanged =
      (input.newPhone && input.newPhone !== target.phone) ||
      (input.newEmail && input.newEmail !== target.email);

    const { sessionsClosed, token } = await this.prisma.$transaction(async (tx) => {
      // L'ancien mot de passe est désactivé dans les deux méthodes.
      const unusable =
        temporaryHash ?? (await this.passwords.hash(randomBytes(32).toString("base64url")));
      await tx.passwordResetToken.updateMany({
        where: { userId, usedAt: null, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: unusable,
          mustChangePassword: input.method === "TEMPORARY_PASSWORD",
          passwordChangedAt: now,
          sessionVersion: { increment: 1 },
          phone,
          email,
        },
      });
      if (target.clientId && contactChanged && target.role === "CLIENT") {
        await tx.client.update({
          where: { id: target.clientId },
          data: {
            ...(input.newPhone ? { phone: input.newPhone } : {}),
            ...(input.newEmail ? { email: input.newEmail } : {}),
          },
        });
      }
      const closed = await this.tokens.revokeAllForUsers([userId], tx);
      const resetToken =
        input.method === "LINK"
          ? await this.createToken(
              userId,
              "ADMIN_LINK",
              linkExpiresAt,
              actor.userId,
              tx,
              input.reason,
            )
          : null;
      return { sessionsClosed: closed, token: resetToken };
    });
    await this.sessions.invalidate(userId);

    let sentByWhatsApp: string | null = null;
    let sentByEmail: string | null = null;
    if (token) {
      const link = this.linkFor(token);
      const validity = `${this.config.PASSWORD_RESET_LINK_TTL_MINUTES} minutes`;
      const base = {
        event: "account.password_reset_link" as const,
        userId,
        clientId: target.clientId,
      };
      if (phone) {
        const sent = await this.notifications.sendSensitive({
          ...base,
          channel: "WHATSAPP",
          recipient: phone,
          payload: { login: target.login, link, validity },
          redactedPayload: { login: target.login, link: "[lien masqué]", validity },
        });
        if (sent.ok) sentByWhatsApp = phone;
      }
      if (email) {
        const sent = await this.notifications.sendSensitive({
          ...base,
          channel: "EMAIL",
          recipient: email,
          payload: { login: target.login, link, validity },
          redactedPayload: { login: target.login, link: "[lien masqué]", validity },
        });
        if (sent.ok) sentByEmail = email;
      }
    }

    if (contactChanged) {
      await this.audit.record({
        action: "client.contact_changed",
        actor,
        meta,
        target: { type: "user", id: userId, label: target.login },
        clientId: target.clientId,
        reason: input.reason,
        metadata: {
          phoneChanged: !!input.newPhone && input.newPhone !== target.phone,
          emailChanged: !!input.newEmail && input.newEmail !== target.email,
        },
      });
      if (target.email && input.newEmail && input.newEmail !== target.email) {
        // Prévenir aussi l'ancienne adresse (§5.5 : changements d'identifiants notifiés).
        await this.notifications.sendSensitive({
          event: "account.contact_changed",
          channel: "EMAIL",
          recipient: target.email,
          userId,
          clientId: target.clientId,
          payload: { login: target.login, fields: "e-mail" },
          redactedPayload: { login: target.login, fields: "e-mail" },
        });
      }
    }

    const auditReference = await this.audit.record({
      action:
        input.method === "LINK"
          ? "auth.password.admin_reset_link"
          : "auth.password.admin_temporary",
      actor,
      meta,
      target: {
        type: "user",
        id: userId,
        label: target.client ? `${target.login} · ${target.client.name}` : target.login,
      },
      clientId: target.clientId,
      reason: input.reason,
      metadata: {
        identityVerified: true,
        sessionsClosed,
        sentByWhatsApp: !!sentByWhatsApp,
        sentByEmail: !!sentByEmail,
      },
    });

    if (input.method === "LINK" && !sentByWhatsApp && !sentByEmail) {
      throw new AppException(
        "RESET_LINK_NOT_DELIVERED",
        "Le mot de passe a été désactivé mais le lien n'a pu être envoyé. Réessayez ou utilisez un mot de passe temporaire.",
        HttpStatus.SERVICE_UNAVAILABLE,
        { auditReference },
      );
    }

    return {
      method: input.method,
      login: target.login,
      sentByWhatsApp,
      sentByEmail,
      expiresAt: token ? linkExpiresAt.toISOString() : null,
      temporaryPassword,
      sessionsClosed,
      auditReference,
    };
  }

  linkFor(token: string): string {
    return `${this.config.APP_URL.replace(/\/$/, "")}/reinitialiser-mot-de-passe?token=${encodeURIComponent(token)}`;
  }

  private async createToken(
    userId: string,
    method: ResetMethod,
    expiresAt: Date,
    initiatedById: string | null,
    tx?: Prisma.TransactionClient,
    reason?: string,
  ): Promise<string> {
    const db = tx ?? this.prisma;
    const token = randomBytes(32).toString("base64url");
    await db.passwordResetToken.create({
      data: { userId, method, tokenHash: sha256(token), expiresAt, initiatedById, reason },
    });
    return token;
  }

  private async findUsable(token: string) {
    if (!token || token.length < 20) return null;
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: true },
    });
    if (
      !row ||
      row.usedAt ||
      row.revokedAt ||
      row.expiresAt <= new Date() ||
      row.user.status !== "ACTIVE"
    )
      return null;
    return row;
  }

  static masked(phone: string | null): string | null {
    return phone ? maskPhone(phone) : null;
  }
}

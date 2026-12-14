import { Inject, Injectable } from "@nestjs/common";
import type { OtpChallengeResponse, OtpChannel } from "@camera-ftp/shared";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { RedisService } from "../../common/redis/redis.service";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { maskPhone, NotificationsService } from "../notifications/notifications.service";

export type OtpPurpose = "login" | "password_reset";

interface StoredChallenge {
  id: string;
  purpose: OtpPurpose;
  /** null pour un défi factice (mot de passe oublié sur un compte inconnu). */
  userId: string | null;
  clientId: string | null;
  phone: string | null;
  codeHash: string;
  attemptsLeft: number;
  expiresAt: number;
  resendAvailableAt: number;
  resends: number;
  channel: OtpChannel;
  fellBackToSms: boolean;
  rememberMe: boolean;
  /** Conservé en Redis uniquement en développement pour l'affichage à l'écran. */
  devCode?: string;
}

export type OtpVerifyResult =
  | {
      status: "ok";
      userId: string;
      clientId: string | null;
      channel: OtpChannel;
      rememberMe: boolean;
    }
  | { status: "invalid"; attemptsLeft: number; userId: string | null }
  | { status: "exhausted"; userId: string | null }
  | { status: "expired" };

export type OtpResendResult =
  | { status: "ok"; challenge: OtpChallengeResponse }
  | { status: "too_early"; retryAt: Date }
  | { status: "limit" }
  | { status: "expired" };

/**
 * Codes à usage unique (PC-6) : 6 chiffres, haché (HMAC) dans Redis, jamais en base ni dans les
 * journaux. Validité, tentatives et délai de renvoi sont paramétrables (OTP_* dans .env).
 * Le même mécanisme sert à la connexion (5 min) et au mot de passe oublié (10 min).
 */
@Injectable()
export class OtpService {
  constructor(
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
    private readonly settings: PlatformSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Validité du code : réglable en console pour la connexion, fixe pour le mot de passe oublié. */
  async ttlSeconds(purpose: OtpPurpose): Promise<number> {
    if (purpose !== "login") return this.config.PASSWORD_RESET_CODE_TTL_SECONDS;
    return this.settings.getNumber("security.otp_ttl_seconds", this.config.OTP_TTL_SECONDS);
  }

  private async maxAttempts(): Promise<number> {
    return this.settings.getNumber("security.otp_max_attempts", this.config.OTP_MAX_ATTEMPTS);
  }

  async create(input: {
    purpose: OtpPurpose;
    userId: string | null;
    clientId: string | null;
    phone: string | null;
    preferred: OtpChannel;
    rememberMe?: boolean;
  }): Promise<OtpChallengeResponse> {
    const id = randomUUID();
    const code = this.generateCode();
    const delivery = await this.deliver(
      input.purpose,
      input.phone,
      code,
      input.preferred,
      input.userId,
      input.clientId,
    );
    const now = Date.now();
    const challenge: StoredChallenge = {
      id,
      purpose: input.purpose,
      userId: input.userId,
      clientId: input.clientId,
      phone: input.phone,
      codeHash: this.hash(id, code),
      attemptsLeft: await this.maxAttempts(),
      expiresAt: now + (await this.ttlSeconds(input.purpose)) * 1000,
      resendAvailableAt: now + this.config.OTP_RESEND_DELAY_SECONDS * 1000,
      resends: 0,
      channel: delivery.channel,
      fellBackToSms: delivery.fellBackToSms,
      rememberMe: input.rememberMe ?? false,
      devCode: this.config.NODE_ENV === "development" ? code : undefined,
    };
    await this.save(challenge);
    return this.view(challenge);
  }

  async verify(purpose: OtpPurpose, challengeId: string, code: string): Promise<OtpVerifyResult> {
    const challenge = await this.load(purpose, challengeId);
    if (!challenge || challenge.expiresAt <= Date.now()) return { status: "expired" };

    const expected = Buffer.from(challenge.codeHash, "hex");
    const actual = Buffer.from(this.hash(challenge.id, code), "hex");
    const matches = expected.length === actual.length && timingSafeEqual(expected, actual);

    if (matches && challenge.userId) {
      await this.redis.client.del(this.key(purpose, challengeId));
      return {
        status: "ok",
        userId: challenge.userId,
        clientId: challenge.clientId,
        channel: challenge.channel,
        rememberMe: challenge.rememberMe,
      };
    }

    challenge.attemptsLeft -= 1;
    if (challenge.attemptsLeft <= 0) {
      await this.redis.client.del(this.key(purpose, challengeId));
      return { status: "exhausted", userId: challenge.userId };
    }
    await this.save(challenge);
    return { status: "invalid", attemptsLeft: challenge.attemptsLeft, userId: challenge.userId };
  }

  async resend(
    purpose: OtpPurpose,
    challengeId: string,
    channel?: OtpChannel,
  ): Promise<OtpResendResult> {
    const challenge = await this.load(purpose, challengeId);
    if (!challenge || challenge.expiresAt <= Date.now()) return { status: "expired" };
    if (challenge.resendAvailableAt > Date.now())
      return { status: "too_early", retryAt: new Date(challenge.resendAvailableAt) };
    if (challenge.resends >= this.config.OTP_MAX_RESENDS) return { status: "limit" };

    const code = this.generateCode();
    const preferred = channel ?? challenge.channel;
    const delivery = await this.deliver(
      purpose,
      challenge.phone,
      code,
      preferred,
      challenge.userId,
      challenge.clientId,
    );
    const now = Date.now();
    // Un nouveau code annule le précédent et redonne le nombre de tentatives prévu.
    challenge.codeHash = this.hash(challenge.id, code);
    challenge.attemptsLeft = await this.maxAttempts();
    challenge.expiresAt = now + (await this.ttlSeconds(purpose)) * 1000;
    challenge.resendAvailableAt = now + this.config.OTP_RESEND_DELAY_SECONDS * 1000;
    challenge.resends += 1;
    challenge.channel = delivery.channel;
    challenge.fellBackToSms = delivery.fellBackToSms;
    challenge.devCode = this.config.NODE_ENV === "development" ? code : undefined;
    await this.save(challenge);
    return { status: "ok", challenge: this.view(challenge) };
  }

  private async deliver(
    purpose: OtpPurpose,
    phone: string | null,
    code: string,
    preferred: OtpChannel,
    userId: string | null,
    clientId: string | null,
  ): Promise<{ channel: OtpChannel; fellBackToSms: boolean }> {
    if (!userId || !phone) {
      // Défi factice : rien n'est envoyé, la réponse est identique à un vrai envoi.
      return { channel: preferred, fellBackToSms: false };
    }
    return this.notifications.sendOtp({
      phone,
      code,
      preferred,
      purpose,
      ttlMinutes: Math.round((await this.ttlSeconds(purpose)) / 60),
      userId,
      clientId,
    });
  }

  private view(c: StoredChallenge): OtpChallengeResponse {
    return {
      challengeId: c.id,
      channel: c.channel,
      maskedPhone: c.phone ? maskPhone(c.phone) : "+237 6•• •• •• ••",
      expiresAt: new Date(c.expiresAt).toISOString(),
      resendAvailableAt: new Date(c.resendAvailableAt).toISOString(),
      attemptsRemaining: c.attemptsLeft,
      fellBackToSms: c.fellBackToSms,
      devCode: c.devCode,
    };
  }

  private generateCode(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, "0");
  }

  private hash(challengeId: string, code: string): string {
    return createHmac("sha256", this.config.JWT_REFRESH_SECRET)
      .update(`otp:${challengeId}:${code}`)
      .digest("hex");
  }

  private key(purpose: OtpPurpose, id: string): string {
    return `otp:${purpose}:${id}`;
  }

  private async load(purpose: OtpPurpose, id: string): Promise<StoredChallenge | null> {
    return this.redis.getJson<StoredChallenge>(this.key(purpose, id));
  }

  private async save(c: StoredChallenge): Promise<void> {
    await this.redis.setJson(this.key(c.purpose, c.id), c, (c.expiresAt - Date.now()) / 1000);
  }
}

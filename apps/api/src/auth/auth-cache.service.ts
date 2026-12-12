import { Inject, Injectable, ServiceUnavailableException } from "@nestjs/common";
import type { OnModuleDestroy } from "@nestjs/common";
import type { AuthChannel } from "@camera-ftp/shared";
import { Redis } from "ioredis";
import { AUTH_CONFIG, type AuthConfig } from "./auth.config";

export type OtpRecord = {
  userId: string;
  codeHash: string;
  channel: AuthChannel;
  destination: string;
  attempts: number;
  createdAt: number;
  expiresAt: number;
  resendAt: number;
};

@Injectable()
export class AuthCacheService implements OnModuleDestroy {
  private client: Redis | null = null;
  private connecting: Promise<void> | null = null;

  constructor(@Inject(AUTH_CONFIG) private readonly config: AuthConfig) {}

  async saveOtp(challengeId: string, record: OtpRecord, ttlSeconds: number): Promise<void> {
    await this.setJson(this.otpKey(challengeId), record, ttlSeconds);
  }

  async getOtp(challengeId: string): Promise<OtpRecord | null> {
    return this.getJson<OtpRecord>(this.otpKey(challengeId));
  }

  async deleteOtp(challengeId: string): Promise<void> {
    const redis = await this.connection();
    try {
      await redis.del(this.otpKey(challengeId));
    } catch {
      throw this.unavailable();
    }
  }

  async savePasswordReset(tokenHash: string, userId: string, ttlSeconds: number): Promise<void> {
    const redis = await this.connection();
    try {
      await redis.set(
        this.passwordResetKey(tokenHash),
        userId,
        "EX",
        Math.max(1, Math.trunc(ttlSeconds)),
      );
    } catch {
      throw this.unavailable();
    }
  }

  async consumePasswordReset(tokenHash: string): Promise<string | null> {
    const redis = await this.connection();
    try {
      return await redis.getdel(this.passwordResetKey(tokenHash));
    } catch {
      throw this.unavailable();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client || this.client.status === "end") return;
    await this.client.quit().catch(() => undefined);
    this.client = null;
  }

  private async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const redis = await this.connection();
    try {
      await redis.set(key, JSON.stringify(value), "EX", Math.max(1, Math.trunc(ttlSeconds)));
    } catch {
      throw this.unavailable();
    }
  }

  private async getJson<T>(key: string): Promise<T | null> {
    const redis = await this.connection();
    let raw: string | null;
    try {
      raw = await redis.get(key);
    } catch {
      throw this.unavailable();
    }
    if (!raw) return null;

    try {
      return JSON.parse(raw) as T;
    } catch {
      await redis.del(key).catch(() => undefined);
      return null;
    }
  }

  private async connection(): Promise<Redis> {
    if (!this.client) {
      this.client = new Redis(this.config.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      this.client.on("error", () => undefined);
    }

    if (this.client.status === "wait") {
      if (!this.connecting) {
        this.connecting = this.client.connect().finally(() => {
          this.connecting = null;
        });
      }
      try {
        await this.connecting;
      } catch {
        throw this.unavailable();
      }
    }

    if (this.client.status !== "ready") {
      throw this.unavailable();
    }

    return this.client;
  }

  private otpKey(challengeId: string): string {
    return `auth:otp:${challengeId}`;
  }

  private passwordResetKey(tokenHash: string): string {
    return `auth:password-reset:${tokenHash}`;
  }

  private unavailable(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      code: "AUTH_CACHE_UNAVAILABLE",
      message: "Le service de vérification est temporairement indisponible.",
    });
  }
}

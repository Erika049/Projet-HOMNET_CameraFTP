import { OTP_MAX_ATTEMPTS, OTP_RESEND_DELAY_SECONDS, OTP_TTL_SECONDS } from "@camera-ftp/shared";

export const AUTH_CONFIG = Symbol("AUTH_CONFIG");

export type AuthConfig = {
  accessSecret: string;
  accessTtlSeconds: number;
  refreshTtlSeconds: number;
  otpSecret: string;
  otpTtlSeconds: number;
  otpMaxAttempts: number;
  otpResendDelaySeconds: number;
  otpDebug: boolean;
  cookieSecure: boolean;
  cookieDomain: string | null;
  redisUrl: string;
  appUrl: string;
  passwordResetTtlSeconds: number;
};

export function loadAuthConfig(): AuthConfig {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const accessSecret = process.env.JWT_ACCESS_SECRET ?? "change-me-in-local-development";
  const otpSecret =
    process.env.OTP_SECRET ?? process.env.JWT_REFRESH_SECRET ?? "change-me-in-local-development";

  if (
    nodeEnv === "production" &&
    (accessSecret === "change-me-in-local-development" ||
      otpSecret === "change-me-in-local-development")
  ) {
    throw new Error("Les secrets JWT et OTP doivent être configurés en production.");
  }

  const cookieDomain = process.env.COOKIE_DOMAIN?.trim();

  return {
    accessSecret,
    accessTtlSeconds: parseDurationSeconds(process.env.JWT_ACCESS_TTL, 15 * 60),
    refreshTtlSeconds: parseDurationSeconds(process.env.JWT_REFRESH_TTL, 7 * 24 * 60 * 60),
    otpSecret,
    otpTtlSeconds: parsePositiveInteger(process.env.OTP_TTL_SECONDS, OTP_TTL_SECONDS),
    otpMaxAttempts: parsePositiveInteger(process.env.OTP_MAX_ATTEMPTS, OTP_MAX_ATTEMPTS),
    otpResendDelaySeconds: parsePositiveInteger(
      process.env.OTP_RESEND_DELAY_SECONDS,
      OTP_RESEND_DELAY_SECONDS,
    ),
    otpDebug: process.env.OTP_DEBUG === "true" && nodeEnv !== "production",
    cookieSecure: process.env.COOKIE_SECURE === "true",
    cookieDomain: cookieDomain && cookieDomain !== "localhost" ? cookieDomain : null,
    redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
    appUrl: process.env.APP_URL ?? "http://localhost:5173",
    passwordResetTtlSeconds: parsePositiveInteger(process.env.PASSWORD_RESET_TTL_SECONDS, 30 * 60),
  };
}

export function parseDurationSeconds(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const match = /^(\d+)\s*(s|m|h|d)?$/.exec(value.trim());
  if (!match) return fallback;

  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return fallback;

  const unit = match[2] ?? "s";
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3_600, d: 86_400 };
  return amount * (multipliers[unit] ?? 1);
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

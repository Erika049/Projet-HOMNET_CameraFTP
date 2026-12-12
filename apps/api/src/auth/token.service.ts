import { Inject, Injectable } from "@nestjs/common";
import { AUTH_ROLES, OTP_CODE_LENGTH, type AuthRole } from "@camera-ftp/shared";
import jwt from "jsonwebtoken";
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { AUTH_CONFIG, type AuthConfig } from "./auth.config";

const JWT_ISSUER = "camera-ftp";
const JWT_AUDIENCE = "camera-ftp-api";

export type AccessTokenInput = {
  userId: string;
  sessionId: string;
  role: AuthRole;
  clientId: string | null;
  mustChangePassword: boolean;
};

export type AccessTokenPayload = AccessTokenInput;

@Injectable()
export class TokenService {
  constructor(@Inject(AUTH_CONFIG) private readonly config: AuthConfig) {}

  signAccessToken(input: AccessTokenInput): string {
    return jwt.sign(
      {
        sid: input.sessionId,
        role: input.role,
        clientId: input.clientId,
        mustChangePassword: input.mustChangePassword,
      },
      this.config.accessSecret,
      {
        subject: input.userId,
        expiresIn: this.config.accessTtlSeconds,
        algorithm: "HS256",
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      },
    );
  }

  verifyAccessToken(token: string): AccessTokenPayload | null {
    try {
      const decoded = jwt.verify(token, this.config.accessSecret, {
        algorithms: ["HS256"],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
      });

      if (typeof decoded === "string") return null;
      if (typeof decoded.sub !== "string" || typeof decoded.sid !== "string") return null;
      if (!isAuthRole(decoded.role)) return null;
      if (decoded.clientId !== null && typeof decoded.clientId !== "string") return null;
      if (typeof decoded.mustChangePassword !== "boolean") return null;

      return {
        userId: decoded.sub,
        sessionId: decoded.sid,
        role: decoded.role,
        clientId: decoded.clientId,
        mustChangePassword: decoded.mustChangePassword,
      };
    } catch {
      return null;
    }
  }

  createRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(48).toString("base64url");
    return { token, hash: this.hashToken(token) };
  }

  hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  hashOtp(challengeId: string, code: string): string {
    return createHmac("sha256", this.config.otpSecret)
      .update(`${challengeId}:${code}`)
      .digest("hex");
  }

  matchesOtp(challengeId: string, code: string, expectedHash: string): boolean {
    const actual = Buffer.from(this.hashOtp(challengeId, code), "hex");
    const expected = Buffer.from(expectedHash, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  createOtpCode(): string {
    return randomInt(0, 1_000_000).toString().padStart(OTP_CODE_LENGTH, "0");
  }

  createChallengeId(): string {
    return randomUUID();
  }

  createResetToken(): { token: string; hash: string } {
    const token = randomBytes(32).toString("base64url");
    return { token, hash: this.hashToken(token) };
  }
}

function isAuthRole(value: unknown): value is AuthRole {
  return typeof value === "string" && (AUTH_ROLES as readonly string[]).includes(value);
}

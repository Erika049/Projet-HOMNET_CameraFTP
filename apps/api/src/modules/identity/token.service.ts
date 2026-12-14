import { Inject, Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Prisma } from "@prisma/client";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { RequestMeta } from "../../common/request-meta";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { PrismaService } from "../../database/prisma.service";
import { PlatformSettingsService } from "../../common/settings/platform-settings.service";

export interface AccessClaims {
  sub: string;
  /** Version de session : un écart avec la base invalide immédiatement le jeton. */
  sv: number;
  typ: "access";
}

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  rememberMe: boolean;
}

export type RefreshOutcome =
  | {
      kind: "ok";
      userId: string;
      refreshToken: string;
      refreshExpiresAt: Date;
      rememberMe: boolean;
    }
  | { kind: "invalid" }
  | { kind: "reused"; userId: string };

export const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * Jetons de session : accès JWT court (15 min) et rafraîchissement opaque, haché en base,
 * à rotation obligatoire. La réutilisation d'un jeton déjà tourné révoque toute la famille.
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly settings: PlatformSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  signAccess(userId: string, sessionVersion: number): string {
    const claims: AccessClaims = { sub: userId, sv: sessionVersion, typ: "access" };
    return this.jwt.sign(claims, {
      secret: this.config.JWT_ACCESS_SECRET,
      expiresIn: this.config.JWT_ACCESS_TTL as never,
    });
  }

  verifyAccess(token: string): AccessClaims | null {
    try {
      const claims = this.jwt.verify<AccessClaims>(token, {
        secret: this.config.JWT_ACCESS_SECRET,
      });
      return claims.typ === "access" && typeof claims.sub === "string" ? claims : null;
    } catch {
      return null;
    }
  }

  async openSession(
    user: { id: string; sessionVersion: number },
    rememberMe: boolean,
    meta: RequestMeta,
    tx?: Prisma.TransactionClient,
  ): Promise<IssuedSession> {
    const refresh = await this.createRefresh(user.id, randomUUID(), rememberMe, meta, tx);
    return {
      accessToken: this.signAccess(user.id, user.sessionVersion),
      refreshToken: refresh.token,
      refreshExpiresAt: refresh.expiresAt,
      rememberMe,
    };
  }

  async rotate(token: string, meta: RequestMeta): Promise<RefreshOutcome> {
    const existing = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!existing) return { kind: "invalid" };
    if (existing.revokedAt || existing.rotatedAt) {
      if (existing.rotatedAt && !existing.revokedAt) {
        // Jeton déjà utilisé : vol probable, toute la famille est révoquée.
        await this.prisma.session.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return { kind: "reused", userId: existing.userId };
      }
      return { kind: "invalid" };
    }
    if (existing.expiresAt <= new Date()) return { kind: "invalid" };

    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.session.updateMany({
        where: { id: existing.id, rotatedAt: null, revokedAt: null },
        data: { rotatedAt: new Date() },
      });
      if (claimed.count !== 1) return { kind: "invalid" } as const;
      // La rotation conserve l'échéance de la session d'origine (pas d'allongement infini).
      const next = await this.createRefresh(
        existing.userId,
        existing.familyId,
        existing.rememberMe,
        meta,
        tx,
        existing.expiresAt,
      );
      return {
        kind: "ok",
        userId: existing.userId,
        refreshToken: next.token,
        refreshExpiresAt: next.expiresAt,
        rememberMe: existing.rememberMe,
      } as const;
    });
  }

  async revoke(token: string): Promise<string | null> {
    const existing = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
    });
    if (!existing) return null;
    await this.prisma.session.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return existing.userId;
  }

  /** Ferme toutes les sessions ouvertes d'un ou plusieurs utilisateurs. Renvoie le nombre d'appareils. */
  async revokeAllForUsers(userIds: string[], tx?: Prisma.TransactionClient): Promise<number> {
    const db = tx ?? this.prisma;
    const now = new Date();
    const families = await db.session.findMany({
      where: { userId: { in: userIds }, revokedAt: null, rotatedAt: null, expiresAt: { gt: now } },
      select: { familyId: true },
      distinct: ["familyId"],
    });
    await db.session.updateMany({
      where: { userId: { in: userIds }, revokedAt: null },
      data: { revokedAt: now },
    });
    return families.length;
  }

  private async createRefresh(
    userId: string,
    familyId: string,
    rememberMe: boolean,
    meta: RequestMeta,
    tx?: Prisma.TransactionClient,
    expiresAt?: Date,
  ): Promise<{ token: string; expiresAt: Date }> {
    const db = tx ?? this.prisma;
    const token = randomBytes(48).toString("base64url");
    const sessionHours = rememberMe
      ? this.config.SESSION_REMEMBER_DAYS * 24
      : await this.settings.getNumber(
          "security.session_ttl_hours",
          this.config.SESSION_TTL_HOURS,
        );
    const ttlMs = sessionHours * 3_600_000;
    const expiry = expiresAt ?? new Date(Date.now() + ttlMs);
    await db.session.create({
      data: {
        userId,
        familyId,
        tokenHash: sha256(token),
        rememberMe,
        expiresAt: expiry,
        ipAddress: meta.ip,
        userAgent: meta.userAgent,
      },
    });
    return { token, expiresAt: expiry };
  }
}

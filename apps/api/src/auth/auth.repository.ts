import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../database/prisma.service";
import type { AuthRequestMeta } from "./auth.types";

const userInclude = {
  role: true,
  client: { select: { id: true, status: true } },
} satisfies Prisma.UserInclude;

const sessionInclude = {
  user: { include: userInclude },
} satisfies Prisma.SessionInclude;

export type AuthUserRecord = Prisma.UserGetPayload<{ include: typeof userInclude }>;
export type AuthSessionRecord = Prisma.SessionGetPayload<{ include: typeof sessionInclude }>;

export type CreateSessionInput = {
  userId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  meta: AuthRequestMeta;
};

export type AuthEventInput = {
  type: string;
  success: boolean;
  userId?: string | null;
  clientId?: string | null;
  meta?: AuthRequestMeta;
};

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  findUserByLogin(login: string): Promise<AuthUserRecord | null> {
    return this.prisma.user.findUnique({
      where: { login: login.trim().toLowerCase() },
      include: userInclude,
    });
  }

  findUserById(userId: string): Promise<AuthUserRecord | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      include: userInclude,
    });
  }

  findActiveSessionById(sessionId: string): Promise<AuthSessionRecord | null> {
    return this.prisma.session.findFirst({
      where: {
        id: sessionId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: sessionInclude,
    });
  }

  findActiveSessionByRefreshHash(hash: string): Promise<AuthSessionRecord | null> {
    return this.prisma.session.findFirst({
      where: {
        refreshTokenHash: hash,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: sessionInclude,
    });
  }

  createSession(input: CreateSessionInput): Promise<{ id: string }> {
    return this.prisma.session.create({
      data: {
        userId: input.userId,
        refreshTokenHash: input.refreshTokenHash,
        expiresAt: input.expiresAt,
        ipAddress: input.meta.ipAddress ?? null,
        userAgent: input.meta.userAgent ?? null,
      },
      select: { id: true },
    });
  }

  async rotateSession(
    sessionId: string,
    refreshTokenHash: string,
    meta: AuthRequestMeta,
  ): Promise<void> {
    await this.prisma.session.update({
      where: { id: sessionId },
      data: {
        refreshTokenHash,
        lastUsedAt: new Date(),
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeOtherSessions(userId: string, keepSessionId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, id: { not: keepSessionId }, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async markLogin(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  async updatePassword(userId: string, passwordHash: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: false },
    });
  }

  async recordEvent(input: AuthEventInput): Promise<void> {
    await this.prisma.authEvent.create({
      data: {
        type: input.type,
        success: input.success,
        userId: input.userId ?? null,
        clientId: input.clientId ?? null,
        ipAddress: input.meta?.ipAddress ?? null,
        userAgent: input.meta?.userAgent ?? null,
      },
    });
  }
}

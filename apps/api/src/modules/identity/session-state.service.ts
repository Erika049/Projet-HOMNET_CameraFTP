import { Injectable } from "@nestjs/common";
import type { ClientStatus, Role as UserRole, UserStatus } from "@prisma/client";
import { RedisService } from "../../common/redis/redis.service";
import { PrismaService } from "../../database/prisma.service";

export interface UserState {
  id: string;
  login: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  clientId: string | null;
  clientStatus: ClientStatus | null;
  sessionVersion: number;
  mustChangePassword: boolean;
}

const CACHE_TTL_SECONDS = 60;

/**
 * État d'autorisation d'un utilisateur, mis en cache 60 s. Toute désactivation, réinitialisation
 * ou résiliation appelle {@link invalidate} : l'accès est retiré à la requête suivante (§5.4).
 */
@Injectable()
export class SessionStateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async get(userId: string): Promise<UserState | null> {
    const key = this.key(userId);
    const cached = await this.redis.getJson<UserState>(key);
    if (cached) return cached;

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { client: { select: { status: true } } },
    });
    if (!user) return null;
    const state: UserState = {
      id: user.id,
      login: user.login,
      displayName: user.fullName,
      role: user.role,
      status: user.status,
      clientId: user.clientId,
      clientStatus: user.client?.status ?? null,
      sessionVersion: user.sessionVersion,
      mustChangePassword: user.mustChangePassword,
    };
    await this.redis.setJson(key, state, CACHE_TTL_SECONDS);
    return state;
  }

  async invalidate(...userIds: string[]): Promise<void> {
    if (userIds.length) await this.redis.client.del(...userIds.map((id) => this.key(id)));
  }

  /** Un utilisateur peut-il ouvrir ou garder une session ? */
  static canAccess(state: Pick<UserState, "status" | "role" | "clientStatus">): boolean {
    if (state.status !== "ACTIVE") return false;
    if (state.role === "CLIENT")
      return state.clientStatus === "ACTIVE" || state.clientStatus === "TERMINATING";
    return true;
  }

  private key(userId: string): string {
    return `auth:user:${userId}`;
  }
}

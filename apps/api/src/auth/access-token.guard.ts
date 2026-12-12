import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { AUTH_ROLES, type AuthRole } from "@camera-ftp/shared";
import { AuthRepository } from "./auth.repository";
import type { AuthHttpRequest } from "./auth.types";
import { readAccessToken } from "./cookies";
import { TokenService } from "./token.service";

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly repository: AuthRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthHttpRequest>();
    const token = readAccessToken(request);
    if (!token) throw this.authRequired();

    const payload = this.tokens.verifyAccessToken(token);
    if (!payload) throw this.authRequired();

    const session = await this.repository.findActiveSessionById(payload.sessionId);
    if (!session || session.user.id !== payload.userId) throw this.authRequired();

    const user = session.user;
    if (user.status !== "actif") throw this.accountInactive();
    if (user.role.code === "client" && user.client?.status !== "actif") {
      throw this.accountInactive();
    }
    if (!(AUTH_ROLES as readonly string[]).includes(user.role.code)) throw this.authRequired();

    request.user = {
      userId: user.id,
      sessionId: session.id,
      role: user.role.code as AuthRole,
      clientId: user.clientId,
      mustChangePassword: user.mustChangePassword,
      login: user.login,
      displayName: user.displayName,
    };

    return true;
  }

  private authRequired(): UnauthorizedException {
    return new UnauthorizedException({
      code: "AUTH_REQUIRED",
      message: "Vous devez être connecté pour accéder à cet espace.",
    });
  }

  private accountInactive(): ForbiddenException {
    return new ForbiddenException({
      code: "AUTH_ACCOUNT_INACTIVE",
      message: "Ce compte est désactivé.",
    });
  }
}

import { type CanActivate, type ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { hasPermission, type Permission } from "@camera-ftp/shared";
import { forbidden, unauthorized } from "../../../common/errors";
import {
  ALLOW_PENDING_PASSWORD,
  type AuthenticatedRequest,
  IS_PUBLIC,
  REQUIRED_PERMISSIONS,
} from "../auth.decorators";
import { SessionStateService } from "../session-state.service";
import { TokenService } from "../token.service";

export const ACCESS_COOKIE = "cftp_at";
export const REFRESH_COOKIE = "cftp_rt";

/**
 * Garde global : toute route est protégée sauf celles marquées `@Public()`. Vérifie le jeton,
 * puis l'état courant du compte (actif, client non désactivé, version de session à jour).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly sessions: SessionStateService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = request.cookies as Record<string, string | undefined> | undefined;
    const token = cookies?.[ACCESS_COOKIE];
    if (!token) throw unauthorized("UNAUTHENTICATED", "Veuillez vous connecter.");

    const claims = this.tokens.verifyAccess(token);
    if (!claims) throw unauthorized("SESSION_EXPIRED", "Votre session a expiré.");

    const state = await this.sessions.get(claims.sub);
    if (!state || state.sessionVersion !== claims.sv || !SessionStateService.canAccess(state)) {
      throw unauthorized(
        "SESSION_REVOKED",
        "Votre session a été fermée. Veuillez vous reconnecter.",
      );
    }

    const allowPending = this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_PASSWORD, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (state.mustChangePassword && !allowPending) {
      throw forbidden(
        "PASSWORD_CHANGE_REQUIRED",
        "Vous devez choisir un nouveau mot de passe avant de continuer.",
      );
    }

    request.user = {
      id: state.id,
      login: state.login,
      displayName: state.displayName,
      role: state.role,
      clientId: state.clientId,
      mustChangePassword: state.mustChangePassword,
    };
    return true;
  }
}

/** Garde global des permissions déclarées par `@RequirePermissions()` (moindre privilège, §3). */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(
      REQUIRED_PERMISSIONS,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;
    const user = context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw unauthorized("UNAUTHENTICATED", "Veuillez vous connecter.");
    if (!required.every((permission) => hasPermission(user.role, permission))) {
      throw forbidden("FORBIDDEN", "Vous n'avez pas les droits nécessaires.");
    }
    return true;
  }
}

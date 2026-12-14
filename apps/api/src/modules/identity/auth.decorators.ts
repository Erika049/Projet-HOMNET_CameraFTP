import { createParamDecorator, type ExecutionContext, SetMetadata } from "@nestjs/common";
import type { Permission } from "@camera-ftp/shared";
import type { Role as UserRole } from "@prisma/client";
import type { Request } from "express";
import type { AuditActor } from "../audit/audit.service";

/** Utilisateur authentifié, attaché à la requête par {@link JwtAuthGuard}. */
export interface AuthUser {
  id: string;
  login: string;
  displayName: string;
  role: UserRole;
  clientId: string | null;
  mustChangePassword: boolean;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

export const IS_PUBLIC = "auth:public";
export const REQUIRED_PERMISSIONS = "auth:permissions";
export const ALLOW_PENDING_PASSWORD = "auth:allow-pending-password";

/** Route accessible sans session (connexion, OTP, mot de passe oublié, santé). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Permission(s) exigée(s) : toutes doivent être détenues par le rôle (IAM-01). */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, permissions);

/** Route utilisable alors que le mot de passe temporaire n'a pas encore été changé. */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOW_PENDING_PASSWORD, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => {
    const user = ctx.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw new Error("CurrentUser used on a public route");
    return user;
  },
);

export function actorOf(user: AuthUser): AuditActor {
  return { userId: user.id, role: user.role, label: user.displayName };
}

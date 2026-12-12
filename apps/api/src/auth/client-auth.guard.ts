import {
  createParamDecorator,
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

/**
 * Accès réservé au portail client. La session est ouverte et vérifiée par le garde global
 * `JwtAuthGuard` (module identity, Dév. 2), qui place l'utilisateur sur `request.user` ;
 * ce garde vérifie seulement qu'il s'agit d'un client rattaché à un espace.
 */
export type ClientPrincipal = {
  clientId: string;
  role: "CLIENT";
};

export type ClientRequest = {
  user?: { clientId?: string | null; role?: string };
};

@Injectable()
export class ClientAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<ClientRequest>();

    if (
      request.user?.role !== "CLIENT" ||
      typeof request.user.clientId !== "string" ||
      request.user.clientId.length === 0
    ) {
      throw new UnauthorizedException({
        code: "AUTH_REQUIRED",
        message: "Vous devez être connecté pour accéder à cet espace.",
      });
    }

    return true;
  }
}

export const CurrentClientId = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string => {
    const request = context.switchToHttp().getRequest<ClientRequest>();
    return request.user?.clientId ?? "";
  },
);

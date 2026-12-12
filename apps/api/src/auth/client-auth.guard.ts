import {
  createParamDecorator,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";

export type ClientPrincipal = {
  clientId: string;
  role: "client";
  mustChangePassword?: boolean;
};

export type ClientRequest = {
  user?: Partial<ClientPrincipal>;
};

@Injectable()
export class ClientAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<ClientRequest>();

    if (
      request.user?.role !== "client" ||
      typeof request.user.clientId !== "string" ||
      request.user.clientId.length === 0
    ) {
      throw new UnauthorizedException({
        code: "AUTH_REQUIRED",
        message: "Vous devez être connecté pour accéder à cet espace.",
      });
    }

    if (request.user.mustChangePassword) {
      throw new ForbiddenException({
        code: "PASSWORD_CHANGE_REQUIRED",
        message: "Vous devez changer votre mot de passe avant de continuer.",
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

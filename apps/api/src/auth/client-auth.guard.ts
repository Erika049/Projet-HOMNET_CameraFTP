import {
  createParamDecorator,
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";

export type ClientPrincipal = {
  clientId: string;
  role: "CLIENT" | "client";
};

export type ClientRequest = {
  user?: Partial<ClientPrincipal>;
};

@Injectable()
export class ClientAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<ClientRequest>();

    const user = request.user;
    if (
      !user ||
      (user.role !== "CLIENT" && user.role !== "client") ||
      typeof user.clientId !== "string" ||
      user.clientId.length === 0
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

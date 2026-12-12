import { createParamDecorator, UnauthorizedException, type ExecutionContext } from "@nestjs/common";
import type { AuthHttpRequest, AuthPrincipal } from "./auth.types";

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthPrincipal => {
    const request = context.switchToHttp().getRequest<AuthHttpRequest>();
    if (!request.user) {
      throw new UnauthorizedException({
        code: "AUTH_REQUIRED",
        message: "Vous devez être connecté pour accéder à cet espace.",
      });
    }
    return request.user;
  },
);

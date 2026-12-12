import { HttpException, HttpStatus, type ExecutionContext } from "@nestjs/common";
import { ClientAuthGuard } from "./client-auth.guard";

function context(user?: unknown): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe("ClientAuthGuard", () => {
  const guard = new ClientAuthGuard();

  it("accepte un utilisateur client authentifié", () => {
    expect(guard.canActivate(context({ clientId: "client-1", role: "client" }))).toBe(true);
  });

  it("refuse une requête sans identité client", () => {
    try {
      guard.canActivate(context({ clientId: "client-1", role: "admin" }));
      throw new Error("Une erreur d'authentification était attendue.");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const exception = error as HttpException;
      expect(exception.getStatus()).toBe(HttpStatus.UNAUTHORIZED);
      expect(exception.getResponse()).toMatchObject({ code: "AUTH_REQUIRED" });
    }
  });

  it("refuse un client qui doit changer son mot de passe", () => {
    try {
      guard.canActivate(
        context({ clientId: "client-1", role: "client", mustChangePassword: true }),
      );
      throw new Error("Une erreur de changement de mot de passe était attendue.");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const exception = error as HttpException;
      expect(exception.getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect(exception.getResponse()).toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" });
    }
  });
});

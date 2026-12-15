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

  it("accepte le role global en majuscules", () => {
    expect(guard.canActivate(context({ clientId: "client-1", role: "CLIENT" }))).toBe(true);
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
});

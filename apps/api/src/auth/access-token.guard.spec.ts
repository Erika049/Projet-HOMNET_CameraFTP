import { HttpException, HttpStatus, type ExecutionContext } from "@nestjs/common";
import { AccessTokenGuard } from "./access-token.guard";
import type { AuthRepository, AuthSessionRecord } from "./auth.repository";
import type { AuthHttpRequest } from "./auth.types";
import type { TokenService } from "./token.service";

const SESSION = {
  id: "session-1",
  user: {
    id: "user-1",
    login: "awa.kamga",
    displayName: "Awa Kamga",
    status: "actif",
    mustChangePassword: false,
    clientId: "client-1",
    role: { code: "client" },
    client: { status: "actif" },
  },
} as AuthSessionRecord;

function context(request: AuthHttpRequest): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

function request(accessToken?: string): AuthHttpRequest {
  return {
    ip: "127.0.0.1",
    headers: accessToken ? { cookie: `session=${accessToken}` } : {},
  };
}

describe("AccessTokenGuard", () => {
  const tokens = {
    verifyAccessToken: jest.fn(),
  };
  const repository = {
    findActiveSessionById: jest.fn(),
  };
  const guard = new AccessTokenGuard(
    tokens as unknown as TokenService,
    repository as unknown as AuthRepository,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    tokens.verifyAccessToken.mockReturnValue({
      userId: "user-1",
      sessionId: "session-1",
      role: "client",
      clientId: "client-1",
      mustChangePassword: false,
    });
    repository.findActiveSessionById.mockResolvedValue(SESSION);
  });

  it("refuse une requête sans cookie de session", async () => {
    await expect(guard.canActivate(context(request()))).rejects.toMatchObject({
      response: { code: "AUTH_REQUIRED" },
    });
  });

  it("refuse un jeton invalide", async () => {
    tokens.verifyAccessToken.mockReturnValue(null);
    await expect(guard.canActivate(context(request("invalide")))).rejects.toMatchObject({
      response: { code: "AUTH_REQUIRED" },
    });
  });

  it("refuse une session révoquée ou expirée", async () => {
    repository.findActiveSessionById.mockResolvedValue(null);
    await expect(guard.canActivate(context(request("valide")))).rejects.toMatchObject({
      response: { code: "AUTH_REQUIRED" },
    });
  });

  it("refuse un compte désactivé", async () => {
    repository.findActiveSessionById.mockResolvedValue({
      ...SESSION,
      user: { ...SESSION.user, status: "desactive" },
    });
    try {
      await guard.canActivate(context(request("valide")));
      throw new Error("Une erreur d'accès était attendue.");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(HttpStatus.FORBIDDEN);
      expect((error as HttpException).getResponse()).toMatchObject({
        code: "AUTH_ACCOUNT_INACTIVE",
      });
    }
  });

  it("attache le principal à la requête", async () => {
    const req = request("valide");
    await expect(guard.canActivate(context(req))).resolves.toBe(true);
    expect(req.user).toMatchObject({
      userId: "user-1",
      sessionId: "session-1",
      role: "client",
      clientId: "client-1",
    });
  });
});

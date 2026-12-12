import { HttpException, HttpStatus } from "@nestjs/common";
import type { AuthConfig } from "./auth.config";
import type { AuthCacheService } from "./auth-cache.service";
import type { AuthNotifier } from "./auth.notifier";
import type { AuthRepository, AuthSessionRecord, AuthUserRecord } from "./auth.repository";
import { AuthService } from "./auth.service";
import type { AuthRequestMeta } from "./auth.types";
import type { PasswordService } from "./password.service";
import type { TokenService } from "./token.service";

const META: AuthRequestMeta = {
  ipAddress: "127.0.0.1",
  userAgent: "jest",
};

const CONFIG: AuthConfig = {
  accessSecret: "access-secret",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 604_800,
  otpSecret: "otp-secret",
  otpTtlSeconds: 300,
  otpMaxAttempts: 3,
  otpResendDelaySeconds: 120,
  otpDebug: true,
  cookieSecure: false,
  cookieDomain: null,
  redisUrl: "redis://localhost:6379",
  appUrl: "http://localhost:5173",
  passwordResetTtlSeconds: 1_800,
};

const USER = {
  id: "user-1",
  login: "awa.kamga",
  passwordHash: "password-hash",
  displayName: "Awa Kamga",
  email: "awa.kamga@example.test",
  phone: "+237600000042",
  status: "actif",
  mustChangePassword: false,
  clientId: "client-1",
  role: { id: "role-1", code: "client" },
  client: { id: "client-1", status: "actif" },
} as AuthUserRecord;

const SESSION = {
  id: "session-1",
  userId: USER.id,
  expiresAt: new Date(Date.now() + 3_600_000),
  user: USER,
} as AuthSessionRecord;

async function expectHttpError(
  promise: Promise<unknown>,
  status: number,
  code: string,
): Promise<void> {
  try {
    await promise;
    throw new Error("Une erreur HTTP était attendue.");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpException);
    const exception = error as HttpException;
    expect(exception.getStatus()).toBe(status);
    expect(exception.getResponse()).toMatchObject({ code });
  }
}

describe("AuthService", () => {
  const repository = {
    findUserByLogin: jest.fn(),
    findUserById: jest.fn(),
    findActiveSessionByRefreshHash: jest.fn(),
    createSession: jest.fn(),
    rotateSession: jest.fn(),
    revokeSession: jest.fn(),
    revokeOtherSessions: jest.fn(),
    revokeAllSessions: jest.fn(),
    markLogin: jest.fn(),
    updatePassword: jest.fn(),
    recordEvent: jest.fn(),
  };
  const passwords = {
    verify: jest.fn(),
    hash: jest.fn(),
  };
  const tokens = {
    createChallengeId: jest.fn(),
    createOtpCode: jest.fn(),
    hashOtp: jest.fn(),
    matchesOtp: jest.fn(),
    createRefreshToken: jest.fn(),
    hashToken: jest.fn(),
    signAccessToken: jest.fn(),
    verifyAccessToken: jest.fn(),
    createResetToken: jest.fn(),
  };
  const cache = {
    getOtp: jest.fn(),
    saveOtp: jest.fn(),
    deleteOtp: jest.fn(),
    savePasswordReset: jest.fn(),
    consumePasswordReset: jest.fn(),
  };
  const notifier = {
    sendOtp: jest.fn(),
    sendPasswordReset: jest.fn(),
  };
  const service = new AuthService(
    CONFIG,
    repository as unknown as AuthRepository,
    passwords as unknown as PasswordService,
    tokens as unknown as TokenService,
    cache as unknown as AuthCacheService,
    notifier as unknown as AuthNotifier,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    repository.findUserByLogin.mockResolvedValue(USER);
    repository.findUserById.mockResolvedValue(USER);
    repository.createSession.mockResolvedValue({ id: "session-1" });
    repository.recordEvent.mockResolvedValue(undefined);
    passwords.verify.mockResolvedValue(true);
    passwords.hash.mockResolvedValue("new-password-hash");
    tokens.createChallengeId.mockReturnValue("challenge-1");
    tokens.createOtpCode.mockReturnValue("123456");
    tokens.hashOtp.mockReturnValue("otp-code-hash");
    tokens.matchesOtp.mockReturnValue(true);
    tokens.createRefreshToken.mockReturnValue({ token: "refresh-token", hash: "refresh-hash" });
    tokens.hashToken.mockReturnValue("hashed-token");
    tokens.signAccessToken.mockReturnValue("access-token");
    tokens.createResetToken.mockReturnValue({ token: "reset-token", hash: "reset-hash" });
    cache.saveOtp.mockResolvedValue(undefined);
    cache.deleteOtp.mockResolvedValue(undefined);
    cache.savePasswordReset.mockResolvedValue(undefined);
    notifier.sendOtp.mockResolvedValue(undefined);
    notifier.sendPasswordReset.mockResolvedValue(undefined);
  });

  it("refuse des identifiants inconnus sans révéler le compte", async () => {
    repository.findUserByLogin.mockResolvedValue(null);
    await expectHttpError(
      service.login({ login: "inconnu", password: "Demo123!" }, META),
      HttpStatus.UNAUTHORIZED,
      "AUTH_INVALID_CREDENTIALS",
    );
    expect(notifier.sendOtp).not.toHaveBeenCalled();
  });

  it("refuse un mot de passe incorrect", async () => {
    passwords.verify.mockResolvedValue(false);
    await expectHttpError(
      service.login({ login: "awa.kamga", password: "incorrect" }, META),
      HttpStatus.UNAUTHORIZED,
      "AUTH_INVALID_CREDENTIALS",
    );
  });

  it("refuse un client désactivé", async () => {
    repository.findUserByLogin.mockResolvedValue({
      ...USER,
      client: { id: "client-1", status: "suspendu" },
    });
    await expectHttpError(
      service.login({ login: "awa.kamga", password: "Demo123!" }, META),
      HttpStatus.UNAUTHORIZED,
      "AUTH_INVALID_CREDENTIALS",
    );
  });

  it("envoie un OTP et expose le code en debug local", async () => {
    const challenge = await service.login({ login: "awa.kamga", password: "Demo123!" }, META);

    expect(challenge).toMatchObject({
      challengeId: "challenge-1",
      channel: "whatsapp",
      debugCode: "123456",
    });
    expect(notifier.sendOtp).toHaveBeenCalledWith("whatsapp", USER.phone, "123456");
    expect(cache.saveOtp).toHaveBeenCalled();
  });

  it("ouvre une session quand le code OTP est valide", async () => {
    cache.getOtp.mockResolvedValue({
      userId: USER.id,
      codeHash: "otp-code-hash",
      channel: "whatsapp",
      destination: USER.phone,
      attempts: 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + 60_000,
      resendAt: Date.now() + 60_000,
    });

    const result = await service.verifyOtp({ challengeId: "challenge-1", code: "123456" }, META);

    expect(result.tokens).toMatchObject({
      accessToken: "access-token",
      refreshToken: "refresh-token",
    });
    expect(repository.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER.id,
        refreshTokenHash: "refresh-hash",
      }),
    );
    expect(repository.markLogin).toHaveBeenCalledWith(USER.id);
  });

  it("incrémente les tentatives sur un code OTP incorrect", async () => {
    tokens.matchesOtp.mockReturnValue(false);
    cache.getOtp.mockResolvedValue({
      userId: USER.id,
      codeHash: "otp-code-hash",
      channel: "whatsapp",
      destination: USER.phone,
      attempts: 0,
      createdAt: Date.now(),
      expiresAt: Date.now() + 60_000,
      resendAt: Date.now() + 60_000,
    });

    await expectHttpError(
      service.verifyOtp({ challengeId: "challenge-1", code: "000000" }, META),
      HttpStatus.UNAUTHORIZED,
      "AUTH_OTP_INVALID",
    );
    expect(cache.saveOtp).toHaveBeenCalledWith(
      "challenge-1",
      expect.objectContaining({ attempts: 1 }),
      expect.any(Number),
    );
  });

  it("refuse un challenge OTP expiré", async () => {
    cache.getOtp.mockResolvedValue({
      userId: USER.id,
      codeHash: "otp-code-hash",
      channel: "whatsapp",
      destination: USER.phone,
      attempts: 0,
      createdAt: Date.now() - 120_000,
      expiresAt: Date.now() - 60_000,
      resendAt: Date.now() - 60_000,
    });

    await expectHttpError(
      service.verifyOtp({ challengeId: "challenge-1", code: "123456" }, META),
      HttpStatus.UNAUTHORIZED,
      "AUTH_OTP_EXPIRED",
    );
  });

  it("renouvelle une session active", async () => {
    repository.findActiveSessionByRefreshHash.mockResolvedValue(SESSION);

    const result = await service.refresh("refresh-token", META);

    expect(result.tokens.refreshToken).toBe("refresh-token");
    expect(repository.rotateSession).toHaveBeenCalledWith("session-1", "refresh-hash", META);
  });

  it("refuse un jeton de rafraîchissement inconnu", async () => {
    repository.findActiveSessionByRefreshHash.mockResolvedValue(null);
    await expectHttpError(
      service.refresh("inconnu", META),
      HttpStatus.UNAUTHORIZED,
      "AUTH_SESSION_INVALID",
    );
  });

  it("révoque la session au logout", async () => {
    repository.findActiveSessionByRefreshHash.mockResolvedValue(SESSION);
    await service.logout("refresh-token", null, META);
    expect(repository.revokeSession).toHaveBeenCalledWith("session-1");
  });

  it("refuse un changement de mot de passe avec un mot de passe actuel incorrect", async () => {
    passwords.verify.mockResolvedValue(false);
    await expectHttpError(
      service.changePassword(
        {
          userId: USER.id,
          sessionId: "session-1",
          role: "client",
          clientId: "client-1",
          mustChangePassword: false,
          login: USER.login,
          displayName: USER.displayName,
        },
        { currentPassword: "incorrect", newPassword: "Nouveau123!" },
      ),
      HttpStatus.UNPROCESSABLE_ENTITY,
      "AUTH_PASSWORD_INVALID",
    );
  });

  it("réinitialise le mot de passe et révoque les sessions", async () => {
    cache.consumePasswordReset.mockResolvedValue(USER.id);
    await service.resetPassword({ token: "reset-token", newPassword: "Nouveau123!" });
    expect(repository.updatePassword).toHaveBeenCalledWith(USER.id, "new-password-hash");
    expect(repository.revokeAllSessions).toHaveBeenCalledWith(USER.id);
  });

  it("garde une réponse générique pour un compte inconnu à la récupération", async () => {
    repository.findUserByLogin.mockResolvedValue(null);
    const result = await service.forgotPassword({ login: "inconnu" });
    expect(result).toEqual({
      message: "Si le compte existe, un lien de réinitialisation a été envoyé.",
    });
    expect(cache.savePasswordReset).not.toHaveBeenCalled();
  });
});

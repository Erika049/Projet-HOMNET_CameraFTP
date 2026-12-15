import { Center, Loader } from "@mantine/core";
import type { OtpChannel as ApiOtpChannel, SessionUser } from "@camera-ftp/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { ApiError, errorMessage } from "../../lib/api-client";
import { authApi } from "../../lib/api/identity";
import { isMockModeEnabled } from "../../lib/api/client";
import { fetchClientProfile } from "../portal/api";
import { mockClient } from "../portal/mock-data";
import type { ClientProfile } from "../portal/types";

export type OtpChannel = "whatsapp" | "sms";

export interface AuthSession {
  profile: ClientProfile;
  requiresPasswordChange: boolean;
  authenticatedAt: string;
}

export interface PendingLogin {
  challengeId: string | null;
  login: string;
  destination: string;
  channel: OtpChannel;
  expiresAt: string | null;
  resendAvailableAt: string | null;
  attemptsRemaining: number;
}

interface AuthContextValue {
  session: AuthSession | null;
  pendingLogin: PendingLogin | null;
  startLogin: (login: string, password: string, rememberMe: boolean) => Promise<void>;
  switchChannel: (channel: OtpChannel) => Promise<void>;
  signIn: (code: string) => Promise<void>;
  signOut: () => Promise<void>;
  completePasswordChange: (newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEMO_DESTINATION = "+237 6 •• •• •• 42";
const DEMO_CHALLENGE_ID = "00000000-0000-4000-8000-000000000000";

export function AuthProvider({ children }: { children: ReactNode }) {
  const mockMode = isMockModeEnabled();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [pendingLogin, setPendingLogin] = useState<PendingLogin | null>(null);
  const [restoring, setRestoring] = useState(!mockMode);
  const passwordRef = useRef<string | null>(null);

  useEffect(() => {
    if (mockMode) {
      setRestoring(false);
      return;
    }

    let active = true;
    void (async () => {
      try {
        const user = await authApi.me();
        if (user.role !== "CLIENT" || user.mustChangePassword) return;
        const profile = await fetchClientProfile();
        if (active) setSession(toSession(user, profile));
      } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 401 && error.status !== 403)) {
          console.error("Impossible de restaurer la session client", error);
        }
      } finally {
        if (active) setRestoring(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [mockMode]);

  const startLogin = useCallback(
    async (login: string, password: string, rememberMe: boolean) => {
      if (mockMode) {
        passwordRef.current = password;
        setPendingLogin({
          challengeId: DEMO_CHALLENGE_ID,
          login,
          destination: DEMO_DESTINATION,
          channel: "whatsapp",
          expiresAt: null,
          resendAvailableAt: null,
          attemptsRemaining: 5,
        });
        return;
      }

      const challenge = await authApi.login({ login, password, rememberMe });
      passwordRef.current = password;
      setPendingLogin({
        challengeId: challenge.challengeId,
        login,
        destination: challenge.maskedPhone,
        channel: challenge.channel === "SMS" ? "sms" : "whatsapp",
        expiresAt: challenge.expiresAt,
        resendAvailableAt: challenge.resendAvailableAt,
        attemptsRemaining: challenge.attemptsRemaining,
      });
    },
    [mockMode],
  );

  const switchChannel = useCallback(
    async (channel: OtpChannel) => {
      if (!pendingLogin) return;
      if (mockMode) {
        setPendingLogin((current) => (current ? { ...current, channel } : current));
        return;
      }
      if (!pendingLogin.challengeId) return;

      const challenge = await authApi.resendOtp(
        pendingLogin.challengeId,
        channel.toUpperCase() as ApiOtpChannel,
      );
      setPendingLogin((current) =>
        current
          ? {
              ...current,
              challengeId: challenge.challengeId,
              destination: challenge.maskedPhone,
              channel: challenge.channel === "SMS" ? "sms" : "whatsapp",
              expiresAt: challenge.expiresAt,
              resendAvailableAt: challenge.resendAvailableAt,
              attemptsRemaining: challenge.attemptsRemaining,
            }
          : current,
      );
    },
    [mockMode, pendingLogin],
  );

  const signIn = useCallback(
    async (code: string) => {
      if (mockMode) {
        setSession({
          profile: mockClient,
          requiresPasswordChange: false,
          authenticatedAt: new Date().toISOString(),
        });
        setPendingLogin(null);
        passwordRef.current = null;
        return;
      }

      if (!pendingLogin?.challengeId) {
        throw new Error("La demande de connexion a expiré. Recommencez la connexion.");
      }

      const user = await authApi.verifyOtp(pendingLogin.challengeId, code);
      if (user.role !== "CLIENT") {
        await authApi.logout().catch(() => undefined);
        throw new Error("Cet identifiant n'appartient pas à un espace client.");
      }

      try {
        const profile = await fetchClientProfile();
        setSession(toSession(user, profile));
        setPendingLogin(null);
        if (!user.mustChangePassword) passwordRef.current = null;
      } catch (error) {
        await authApi.logout().catch(() => undefined);
        throw new Error(
          error instanceof ApiError
            ? error.message
            : "Impossible de charger votre espace client. Réessayez.",
        );
      }
    },
    [mockMode, pendingLogin],
  );

  const signOut = useCallback(async () => {
    if (!mockMode) {
      await authApi.logout().catch(() => undefined);
    }
    setSession(null);
    setPendingLogin(null);
    passwordRef.current = null;
  }, [mockMode]);

  const completePasswordChange = useCallback(
    async (newPassword: string) => {
      if (mockMode) {
        setSession((current) =>
          current ? { ...current, requiresPasswordChange: false } : current,
        );
        return;
      }

      const currentPassword = passwordRef.current;
      if (!currentPassword) {
        throw new Error("Reconnectez-vous pour changer votre mot de passe temporaire.");
      }
      const user = await authApi.changePassword(currentPassword, newPassword);
      passwordRef.current = null;
      const profile = await fetchClientProfile();
      setSession(toSession(user, profile));
    },
    [mockMode],
  );

  const value = useMemo(
    () => ({
      session,
      pendingLogin,
      startLogin,
      switchChannel,
      signIn,
      signOut,
      completePasswordChange,
    }),
    [session, pendingLogin, startLogin, switchChannel, signIn, signOut, completePasswordChange],
  );

  if (restoring) {
    return (
      <Center h="100vh">
        <Loader aria-label="Restauration de la session" />
      </Center>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function toSession(user: SessionUser, profile: ClientProfile): AuthSession {
  return {
    profile,
    requiresPasswordChange: user.mustChangePassword,
    authenticatedAt: new Date().toISOString(),
  };
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export function authErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : errorMessage(error);
}

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { mockClient } from "../portal/mock-data";
import type { ClientProfile } from "../portal/types";

export type OtpChannel = "whatsapp" | "sms";

export interface AuthSession {
  profile: ClientProfile;
  requiresPasswordChange: boolean;
  authenticatedAt: string;
}

export interface PendingLogin {
  login: string;
  destination: string;
  channel: OtpChannel;
}

interface AuthContextValue {
  session: AuthSession | null;
  pendingLogin: PendingLogin | null;
  startLogin: (login: string) => void;
  switchChannel: (channel: OtpChannel) => void;
  signIn: () => void;
  signOut: () => void;
  completePasswordChange: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const DEMO_DESTINATION = "+237 6 •• •• •• 42";
const TEMPORARY_PASSWORD_LOGIN = "awa.kamga.temporaire";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [pendingLogin, setPendingLogin] = useState<PendingLogin | null>(null);

  const startLogin = useCallback((login: string) => {
    setPendingLogin({ login, destination: DEMO_DESTINATION, channel: "whatsapp" });
  }, []);

  const switchChannel = useCallback((channel: OtpChannel) => {
    setPendingLogin((current) => (current ? { ...current, channel } : current));
  }, []);

  const signIn = useCallback(() => {
    setSession({
      profile: mockClient,
      requiresPasswordChange: pendingLogin?.login === TEMPORARY_PASSWORD_LOGIN,
      authenticatedAt: new Date().toISOString(),
    });
    setPendingLogin(null);
  }, [pendingLogin]);

  const signOut = useCallback(() => {
    setSession(null);
    setPendingLogin(null);
  }, []);

  const completePasswordChange = useCallback(() => {
    setSession((current) =>
      current ? { ...current, requiresPasswordChange: false } : current,
    );
  }, []);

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
    [
      session,
      pendingLogin,
      startLogin,
      switchChannel,
      signIn,
      signOut,
      completePasswordChange,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

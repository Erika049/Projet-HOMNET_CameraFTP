import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo } from "react";
import type { ReactNode } from "react";
import type { SessionUser } from "@camera-ftp/shared";
import { authApi } from "../../lib/api/identity";
import { SESSION_KEY, useSession } from "../../lib/session";
import { initials } from "../../lib/identity-format";
import type { ClientProfile } from "../portal/types";

/**
 * Session du portail client, adossée à la vraie session de l'API (`GET /auth/me`, module
 * identity). Garde l'interface utilisée par les écrans du portail (`session.profile`, `signOut`).
 */
export interface AuthSession {
  profile: ClientProfile;
  requiresPasswordChange: boolean;
  user: SessionUser;
}

interface AuthContextValue {
  session: AuthSession | null;
  isLoading: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function toClientProfile(user: SessionUser): ClientProfile {
  return {
    id: user.id,
    displayName: user.displayName,
    clientName: user.clientName ?? "",
    initials: initials(user.displayName),
    accountType: user.clientName ? `Client · ${user.clientName}` : "Client",
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useSession();

  const signOut = useCallback(async () => {
    await authApi.logout().catch(() => undefined);
    queryClient.setQueryData(SESSION_KEY, null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session: data
        ? {
            profile: toClientProfile(data),
            requiresPasswordChange: data.mustChangePassword,
            user: data,
          }
        : null,
      isLoading,
      signOut,
    }),
    [data, isLoading, signOut],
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

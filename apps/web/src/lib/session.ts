import { hasPermission, type Permission, type SessionUser } from "@camera-ftp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ApiError } from "./api-client";
import { authApi } from "./api/identity";

export const SESSION_KEY = ["session"] as const;

/**
 * Routes d'authentification, communes à tous les profils (client, support, administrateurs).
 * `RESET_PASSWORD` est aussi construite par l'API dans le lien envoyé par e-mail.
 */
export const AUTH_ROUTES = {
  LOGIN: "/connexion",
  FORGOT_PASSWORD: "/mot-de-passe-oublie",
  CHANGE_PASSWORD: "/changer-mot-de-passe",
  RESET_PASSWORD: "/reinitialiser-mot-de-passe",
} as const;

/** Utilisateur connecté, ou `null` sans session. */
export function useSession() {
  return useQuery<SessionUser | null>({
    queryKey: SESSION_KEY,
    queryFn: async () => {
      try {
        return await authApi.me();
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403))
          return null;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useSetSession() {
  const queryClient = useQueryClient();
  return (user: SessionUser | null) => {
    queryClient.setQueryData(SESSION_KEY, user);
    if (!user) queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== SESSION_KEY[0] });
  };
}

export function can(user: SessionUser | null | undefined, permission: Permission): boolean {
  return !!user && hasPermission(user.role, permission);
}

/** Page d'accueil selon le profil : espace client ou console HOMNET. */
export function homeFor(user: SessionUser): string {
  if (user.mustChangePassword) return AUTH_ROUTES.CHANGE_PASSWORD;
  return user.role === "CLIENT" ? "/" : "/admin/clients";
}

/** Déconnexion commune : ferme la session côté API, vide le cache et revient à la connexion. */
export function useSignOut() {
  const setSession = useSetSession();
  const navigate = useNavigate();
  return async () => {
    await authApi.logout().catch(() => undefined);
    setSession(null);
    navigate(AUTH_ROUTES.LOGIN, { replace: true });
  };
}

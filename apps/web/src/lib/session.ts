import { hasPermission, type Permission, type SessionUser } from "@camera-ftp/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "./api-client";
import { authApi } from "./api/identity";

export const SESSION_KEY = ["session"] as const;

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

/** Page d'accueil selon le profil. */
export function homeFor(user: SessionUser): string {
  if (user.mustChangePassword) return "/changer-mot-de-passe";
  return user.role === "CLIENT" ? "/espace" : "/admin/clients";
}

import { Center, Loader } from "@mantine/core";
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { AUTH_ROUTES, homeFor, useSession } from "../lib/session";

/**
 * Gardes de navigation communes à l'espace client et à la console HOMNET. Une seule session
 * (`/auth/me`) décide de l'accès : chaque profil est renvoyé vers son espace.
 */

export function FullPageLoader() {
  return (
    <Center h="100vh">
      <Loader aria-label="Chargement de la session" />
    </Center>
  );
}

/** Écrans réservés aux visiteurs non connectés (connexion) : un connecté rejoint son espace. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const { data: user, isLoading } = useSession();
  if (isLoading) return <FullPageLoader />;
  return user ? <Navigate to={homeFor(user)} replace /> : <>{children}</>;
}

/** Exige une session et un mot de passe définitif ; sinon connexion ou changement imposé. */
function useSessionGate() {
  const { data: user, isLoading } = useSession();
  const location = useLocation();
  if (isLoading) return { redirect: <FullPageLoader />, user: null };
  if (!user) {
    return {
      redirect: (
        <Navigate
          to={AUTH_ROUTES.LOGIN}
          replace
          state={{ from: location.pathname + location.search }}
        />
      ),
      user: null,
    };
  }
  if (user.mustChangePassword) {
    return { redirect: <Navigate to={AUTH_ROUTES.CHANGE_PASSWORD} replace />, user };
  }
  return { redirect: null, user };
}

/** Espace client : un profil HOMNET est renvoyé vers la console. */
export function RequireClient() {
  const { redirect, user } = useSessionGate();
  if (redirect) return redirect;
  if (user && user.role !== "CLIENT") return <Navigate to={homeFor(user)} replace />;
  return <Outlet />;
}

/** Console HOMNET : un client est renvoyé vers son espace. */
export function RequireStaff() {
  const { redirect, user } = useSessionGate();
  if (redirect) return redirect;
  if (user?.role === "CLIENT") return <Navigate to="/" replace />;
  return <Outlet />;
}

import { Center, Loader } from "@mantine/core";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext";

/** Portail client : session client obligatoire, mot de passe temporaire changé. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { session, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  }

  if (!session) {
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  }

  if (session.requiresPasswordChange) {
    return <Navigate to="/changement-mot-de-passe" replace />;
  }

  if (session.user.role !== "CLIENT") {
    return <Navigate to="/admin/clients" replace />;
  }

  return <>{children}</>;
}

import { Navigate, Route, useLocation } from "react-router-dom";
import { ChangePasswordPage } from "../features/identity/ChangePasswordPage";
import { ForgotPasswordPage } from "../features/identity/ForgotPasswordPage";
import { LoginPage } from "../features/identity/LoginPage";
import { ResetPasswordPage } from "../features/identity/ResetPasswordPage";
import { AUTH_ROUTES } from "../lib/session";
import { PublicOnly } from "./guards";

/** Anciennes adresses (portail client et console séparés), conservées pour les favoris. */
const LEGACY_REDIRECTS: Record<string, string> = {
  "/login": AUTH_ROUTES.LOGIN,
  "/otp": AUTH_ROUTES.LOGIN,
  "/admin/connexion": AUTH_ROUTES.LOGIN,
  "/admin/mot-de-passe-oublie": AUTH_ROUTES.FORGOT_PASSWORD,
  "/admin/changer-mot-de-passe": AUTH_ROUTES.CHANGE_PASSWORD,
  "/changement-mot-de-passe": AUTH_ROUTES.CHANGE_PASSWORD,
  "/reinitialisation": AUTH_ROUTES.RESET_PASSWORD,
};

/** Redirige en gardant la requête (jeton de réinitialisation) et l'état de navigation. */
function LegacyRedirect({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={{ pathname: to, search: location.search }} state={location.state} replace />;
}

/**
 * Authentification unique pour tous les profils : mêmes écrans, mêmes adresses. Après la
 * connexion, chaque profil rejoint son espace (`homeFor`).
 */
export function authRoutes() {
  return (
    <>
      <Route
        path={AUTH_ROUTES.LOGIN}
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route path={AUTH_ROUTES.FORGOT_PASSWORD} element={<ForgotPasswordPage />} />
      <Route path={AUTH_ROUTES.CHANGE_PASSWORD} element={<ChangePasswordPage />} />
      <Route path={AUTH_ROUTES.RESET_PASSWORD} element={<ResetPasswordPage />} />
      {Object.entries(LEGACY_REDIRECTS).map(([from, to]) => (
        <Route key={from} path={from} element={<LegacyRedirect to={to} />} />
      ))}
    </>
  );
}

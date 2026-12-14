import { Outlet, Route, Routes } from "react-router-dom";
import { ClientShell } from "../components/layout/ClientShell";
import { RequireAuth } from "../features/auth/RequireAuth";
import { LoginPage } from "../pages/auth/LoginPage";
import { OtpPage } from "../pages/auth/OtpPage";
import { ForgotPasswordPage } from "../pages/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "../pages/auth/ResetPasswordPage";
import { ForcedPasswordChangePage } from "../pages/auth/ForcedPasswordChangePage";
import { CamerasPage } from "../pages/portal/CamerasPage";
import { DashboardPage } from "../pages/portal/DashboardPage";
import { ExportsPage } from "../pages/portal/ExportsPage";
import { GalleryPage } from "../pages/portal/GalleryPage";
import { NewVideoPage } from "../pages/portal/NewVideoPage";
import { OfferPage } from "../pages/portal/OfferPage";
import { VideosPage } from "../pages/portal/VideosPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { consoleRoutes } from "./ConsoleRoutes";

function ProtectedLayout() {
  return (
    <RequireAuth>
      <ClientShell>
        <Outlet />
      </ClientShell>
    </RequireAuth>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      {consoleRoutes()}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/otp" element={<OtpPage />} />
      <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
      <Route path="/reinitialisation" element={<ResetPasswordPage />} />
      <Route path="/changement-mot-de-passe" element={<ForcedPasswordChangePage />} />
      <Route element={<ProtectedLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="/cameras" element={<CamerasPage />} />
        <Route path="/offre" element={<OfferPage />} />
        <Route path="/galerie" element={<GalleryPage />} />
        <Route path="/videos" element={<VideosPage />} />
        <Route path="/videos/nouvelle" element={<NewVideoPage />} />
        <Route path="/exports" element={<ExportsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

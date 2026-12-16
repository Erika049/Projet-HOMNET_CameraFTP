import { Outlet, Route, Routes } from "react-router-dom";
import { ClientShell } from "../components/layout/ClientShell";
import { CamerasPage } from "../pages/portal/CamerasPage";
import { DashboardPage } from "../pages/portal/DashboardPage";
import { ExportsPage } from "../pages/portal/ExportsPage";
import { GalleryPage } from "../pages/portal/GalleryPage";
import { NewVideoPage } from "../pages/portal/NewVideoPage";
import { OfferPage } from "../pages/portal/OfferPage";
import { VideosPage } from "../pages/portal/VideosPage";
import { NotFoundPage } from "../pages/NotFoundPage";
import { NotificationsPage } from "../features/notifications/NotificationsPage";
import { authRoutes } from "./AuthRoutes";
import { consoleRoutes } from "./ConsoleRoutes";
import { RequireClient } from "./guards";

function ClientLayout() {
  return (
    <ClientShell>
      <Outlet />
    </ClientShell>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      {authRoutes()}
      {consoleRoutes()}
      <Route element={<RequireClient />}>
        <Route element={<ClientLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="/cameras" element={<CamerasPage />} />
          <Route path="/offre" element={<OfferPage />} />
          <Route path="/galerie" element={<GalleryPage />} />
          <Route path="/videos" element={<VideosPage />} />
          <Route path="/videos/nouvelle" element={<NewVideoPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/exports" element={<ExportsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}

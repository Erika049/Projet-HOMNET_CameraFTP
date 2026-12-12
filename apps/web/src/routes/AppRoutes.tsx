import { Center, Loader, Paper, Stack, Text, Title } from "@mantine/core";
import type { Permission } from "@camera-ftp/shared";
import type { ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AppShellLayout, type NavItem } from "../components/AppShellLayout";
import { ClientShell } from "../components/layout/ClientShell";
import {
  IconArchive,
  IconGrid,
  IconInbox,
  IconList,
  IconPulse,
  IconSettings,
  IconStar,
  IconUsers,
  IconVideo,
} from "../components/ui-icons";
import { AccountPage } from "../features/account/AccountPage";
import { AuditPage } from "../features/admin/audit/AuditPage";
import { ClientDetailPage } from "../features/admin/clients/ClientDetailPage";
import { ClientsListPage } from "../features/admin/clients/ClientsListPage";
import { StaffPage } from "../features/admin/staff/StaffPage";
import { ChangePasswordPage } from "../features/auth/ChangePasswordPage";
import { ForgotPasswordPage } from "../features/auth/ForgotPasswordPage";
import { LoginPage } from "../features/auth/LoginPage";
import { RequireAuth } from "../features/auth/RequireAuth";
import { ResetPasswordPage } from "../features/auth/ResetPasswordPage";
import { can, homeFor, useSession } from "../lib/session";
import { NotFoundPage } from "../pages/NotFoundPage";
import { CamerasPage } from "../pages/portal/CamerasPage";
import { DashboardPage } from "../pages/portal/DashboardPage";
import { ExportsPage } from "../pages/portal/ExportsPage";
import { GalleryPage } from "../pages/portal/GalleryPage";
import { NewVideoPage } from "../pages/portal/NewVideoPage";
import { OfferPage } from "../pages/portal/OfferPage";
import { VideosPage } from "../pages/portal/VideosPage";

/**
 * Routes du portail :
 * - authentification (Dév. 2) : connexion + OTP, mot de passe oublié, lien de réinitialisation ;
 * - espace client (Dév. 3) : tableau de bord, caméras, galerie, vidéos, exports, offre, compte ;
 * - console HOMNET (Dév. 2 et 4) : clients, journal d'audit, équipe.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route path="/connexion" element={<Navigate to="/login" replace />} />
      <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
      <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />
      <Route path="/reinitialisation" element={<ResetPasswordPage />} />
      <Route path="/changement-mot-de-passe" element={<ChangePasswordPage />} />

      <Route element={<RequireStaff />}>
        <Route element={<AdminShell />}>
          <Route path="/admin" element={<Navigate to="/admin/clients" replace />} />
          <Route
            path="/admin/clients"
            element={
              <Guard permission="clients.read">
                <ClientsListPage />
              </Guard>
            }
          />
          <Route
            path="/admin/clients/:id"
            element={
              <Guard permission="clients.read">
                <ClientDetailPage />
              </Guard>
            }
          />
          <Route
            path="/admin/journal"
            element={
              <Guard permission="audit.read">
                <AuditPage />
              </Guard>
            }
          />
          <Route
            path="/admin/parametres"
            element={
              <Guard permission="staff.manage">
                <StaffPage />
              </Guard>
            }
          />
          <Route path="/admin/*" element={<UpcomingScreen />} />
        </Route>
      </Route>

      <Route element={<ProtectedLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="/cameras" element={<CamerasPage />} />
        <Route path="/offre" element={<OfferPage />} />
        <Route path="/galerie" element={<GalleryPage />} />
        <Route path="/videos" element={<VideosPage />} />
        <Route path="/videos/nouvelle" element={<NewVideoPage />} />
        <Route path="/exports" element={<ExportsPage />} />
        <Route path="/compte" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

function ProtectedLayout() {
  return (
    <RequireAuth>
      <ClientShell>
        <Outlet />
      </ClientShell>
    </RequireAuth>
  );
}

function FullPageLoader() {
  return (
    <Center h="100vh">
      <Loader />
    </Center>
  );
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { data: user, isLoading } = useSession();
  if (isLoading) return <FullPageLoader />;
  return user ? <Navigate to={homeFor(user)} replace /> : <>{children}</>;
}

function RequireStaff() {
  const { data: user, isLoading } = useSession();
  const location = useLocation();
  if (isLoading) return <FullPageLoader />;
  if (!user)
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (user.mustChangePassword) return <Navigate to="/changement-mot-de-passe" replace />;
  if (user.role === "CLIENT") return <Navigate to="/" replace />;
  return <Outlet />;
}

function Guard({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { data: user } = useSession();
  if (!can(user, permission)) {
    return (
      <Paper withBorder p="xl" radius="md">
        <Title order={3}>Accès non autorisé</Title>
        <Text size="sm" c="dimmed" mt="xs">
          Votre profil ne permet pas d'ouvrir cet écran.
        </Text>
      </Paper>
    );
  }
  return <>{children}</>;
}

function AdminShell() {
  const { data: user } = useSession();
  const nav: NavItem[] = [
    { to: "/admin/tableau-de-bord", label: "Tableau de bord", icon: IconGrid },
    { to: "/admin/clients", label: "Clients", icon: IconUsers, hidden: !can(user, "clients.read") },
    { to: "/admin/cameras", label: "Caméras", icon: IconVideo },
    { to: "/admin/offres", label: "Offres", icon: IconStar },
    { to: "/admin/archivage", label: "Archivage", icon: IconArchive },
    { to: "/admin/demandes", label: "Demandes", icon: IconInbox },
    { to: "/admin/supervision", label: "Supervision", icon: IconPulse },
    {
      to: "/admin/journal",
      label: "Journal d'audit",
      icon: IconList,
      hidden: !can(user, "audit.read"),
    },
    {
      to: "/admin/parametres",
      label: "Paramètres",
      icon: IconSettings,
      hidden: !can(user, "staff.manage"),
    },
  ];
  return (
    <AppShellLayout
      section="Administration"
      nav={nav}
      searchPlaceholder="Rechercher un client, une caméra, une demande…"
    >
      <Outlet />
    </AppShellLayout>
  );
}

/** Emplacement des écrans de la console réalisés par les autres modules. */
function UpcomingScreen() {
  const location = useLocation();
  return (
    <Stack gap="xs">
      <Title order={1} fz={26}>
        Écran en cours de réalisation
      </Title>
      <Text size="sm" c="dimmed">
        Cet écran ({location.pathname}) est développé dans un autre module du projet.
      </Text>
    </Stack>
  );
}

import { Center, Loader, Paper, Stack, Text, Title } from "@mantine/core";
import type { Permission } from "@camera-ftp/shared";
import type { ReactNode } from "react";
import { Navigate, Outlet, Route, useLocation } from "react-router-dom";
import { AppShellLayout, type NavItem } from "../components/AppShellLayout";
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
import { ArchivePage } from "../features/admin/archive/ArchivePage";
import { AuditPage } from "../features/admin/audit/AuditPage";
import { CamerasPage } from "../features/admin/cameras/CamerasPage";
import { ClientDetailPage } from "../features/admin/clients/ClientDetailPage";
import { ClientsListPage } from "../features/admin/clients/ClientsListPage";
import { DashboardPage } from "../features/admin/dashboard/DashboardPage";
import { OffersPage } from "../features/admin/offers/OffersPage";
import { RequestsPage } from "../features/admin/requests/RequestsPage";
import { GlobalSearch } from "../features/admin/search/GlobalSearch";
import { ParametresPage } from "../features/admin/settings/ParametresPage";
import { SupervisionPage } from "../features/admin/supervision/SupervisionPage";
import { ChangePasswordPage } from "../features/identity/ChangePasswordPage";
import { ForgotPasswordPage } from "../features/identity/ForgotPasswordPage";
import { LoginPage } from "../features/identity/LoginPage";
import { ResetPasswordPage } from "../features/identity/ResetPasswordPage";
import { can, homeFor, useSession } from "../lib/session";

/**
 * Routes du module identité (Dév. 2), séparées du portail client (Dév. 3) :
 * connexion réelle avec OTP, mot de passe oublié, lien de réinitialisation et console HOMNET.
 * Le portail client garde ses propres écrans ; le branchement de sa connexion sur l'API
 * (`/admin/connexion` ou `authApi`) est à décider avec Lionel.
 */
export function consoleRoutes() {
  return (
    <>
      <Route
        path="/admin/connexion"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route path="/admin/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
      <Route path="/admin/changer-mot-de-passe" element={<ChangePasswordPage />} />
      <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />

      <Route element={<RequireStaff />}>
        <Route element={<AdminShell />}>
          <Route path="/admin" element={<Navigate to="/admin/tableau-de-bord" replace />} />
          <Route
            path="/admin/tableau-de-bord"
            element={<DashboardPage />}
          />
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
            path="/admin/cameras"
            element={
              <Guard permission="cameras.read">
                <CamerasPage />
              </Guard>
            }
          />
          <Route
            path="/admin/offres"
            element={
              <Guard permission="settings.manage">
                <OffersPage />
              </Guard>
            }
          />
          <Route
            path="/admin/archivage"
            element={
              <Guard permission="archives.manage">
                <ArchivePage />
              </Guard>
            }
          />
          <Route
            path="/admin/demandes"
            element={
              <Guard permission="exports.validate">
                <RequestsPage />
              </Guard>
            }
          />
          <Route
            path="/admin/supervision"
            element={<SupervisionPage />}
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
                <ParametresPage />
              </Guard>
            }
          />
          <Route path="/admin/*" element={<UpcomingScreen />} />
        </Route>
      </Route>
    </>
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
  if (!user) {
    return (
      <Navigate
        to="/admin/connexion"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }
  if (user.mustChangePassword) return <Navigate to="/admin/changer-mot-de-passe" replace />;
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
      searchSlot={<GlobalSearch />}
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

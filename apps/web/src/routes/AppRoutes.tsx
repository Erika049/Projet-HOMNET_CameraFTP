import { Center, Loader, Paper, Stack, Text, Title } from "@mantine/core";
import type { Permission } from "@camera-ftp/shared";
import type { ReactNode } from "react";
import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AppShellLayout, type NavItem } from "../components/AppShellLayout";
import {
  IconArchive,
  IconFile,
  IconGrid,
  IconInbox,
  IconList,
  IconPlay,
  IconPulse,
  IconSettings,
  IconShield,
  IconStar,
  IconUserShield,
  IconUsers,
  IconVideo,
} from "../components/icons";
import { AccountPage } from "../features/account/AccountPage";
import { AuditPage } from "../features/admin/audit/AuditPage";
import { ClientDetailPage } from "../features/admin/clients/ClientDetailPage";
import { ClientsListPage } from "../features/admin/clients/ClientsListPage";
import { StaffPage } from "../features/admin/staff/StaffPage";
import { ChangePasswordPage } from "../features/auth/ChangePasswordPage";
import { ForgotPasswordPage } from "../features/auth/ForgotPasswordPage";
import { LoginPage } from "../features/auth/LoginPage";
import { ResetPasswordPage } from "../features/auth/ResetPasswordPage";
import { can, homeFor, useSession } from "../lib/session";

/**
 * Routes du portail. Les écrans d'authentification, de clients, d'audit et d'équipe sont livrés ;
 * les autres entrées de menu pointent vers les écrans des autres modules (en cours).
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/connexion"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route path="/mot-de-passe-oublie" element={<ForgotPasswordPage />} />
      <Route path="/reinitialiser-mot-de-passe" element={<ResetPasswordPage />} />
      <Route path="/changer-mot-de-passe" element={<ChangePasswordPage />} />

      <Route element={<RequireSession staff />}>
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

      <Route element={<RequireSession client />}>
        <Route element={<ClientShell />}>
          <Route path="/espace" element={<UpcomingScreen title="Tableau de bord" />} />
          <Route path="/espace/compte" element={<AccountPage />} />
          <Route path="/espace/*" element={<UpcomingScreen />} />
        </Route>
      </Route>

      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  );
}

function FullPageLoader() {
  return (
    <Center h="100vh">
      <Loader />
    </Center>
  );
}

function HomeRedirect() {
  const { data: user, isLoading } = useSession();
  if (isLoading) return <FullPageLoader />;
  return <Navigate to={user ? homeFor(user) : "/connexion"} replace />;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { data: user, isLoading } = useSession();
  if (isLoading) return <FullPageLoader />;
  return user ? <Navigate to={homeFor(user)} replace /> : <>{children}</>;
}

function RequireSession({ staff, client }: { staff?: boolean; client?: boolean }) {
  const { data: user, isLoading } = useSession();
  const location = useLocation();
  if (isLoading) return <FullPageLoader />;
  if (!user)
    return (
      <Navigate to="/connexion" replace state={{ from: location.pathname + location.search }} />
    );
  if (user.mustChangePassword) return <Navigate to="/changer-mot-de-passe" replace />;
  if (staff && user.role === "CLIENT") return <Navigate to="/espace" replace />;
  if (client && user.role !== "CLIENT") return <Navigate to="/admin/clients" replace />;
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

function ClientShell() {
  const nav: NavItem[] = [
    { to: "/espace", label: "Tableau de bord", icon: IconGrid, end: true },
    { to: "/espace/cameras", label: "Mes caméras", icon: IconVideo },
    { to: "/espace/galerie", label: "Galerie", icon: IconFile },
    { to: "/espace/videos", label: "Vidéos timelapse", icon: IconPlay },
    { to: "/espace/exports", label: "Exports et preuves", icon: IconShield },
    { to: "/espace/offre", label: "Mon offre", icon: IconStar },
    { to: "/espace/compte", label: "Mon compte", icon: IconUserShield },
  ];
  return (
    <AppShellLayout
      section="Espace client"
      nav={nav}
      searchPlaceholder="Rechercher une caméra, une vidéo…"
    >
      <Outlet />
    </AppShellLayout>
  );
}

/** Emplacement des écrans réalisés par les autres modules (caméras, galerie, vidéos, offres…). */
function UpcomingScreen({ title }: { title?: string }) {
  const location = useLocation();
  return (
    <Stack gap="xs">
      <Title order={1} fz={26}>
        {title ?? "Écran en cours de réalisation"}
      </Title>
      <Text size="sm" c="dimmed">
        Cet écran ({location.pathname}) est développé dans un autre module du projet.
      </Text>
    </Stack>
  );
}

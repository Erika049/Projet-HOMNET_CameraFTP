import { Paper, Stack, Text, Title } from "@mantine/core";
import type { Permission } from "@camera-ftp/shared";
import type { ReactNode } from "react";
import { Navigate, Outlet, Route, useLocation, useNavigate } from "react-router-dom";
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
import { ParametresPage } from "../features/admin/settings/ParametresPage";
import { SupervisionPage } from "../features/admin/supervision/SupervisionPage";
import { NotificationsPage } from "../features/notifications/NotificationsPage";
import { GlobalSearchPage } from "../features/admin/search/GlobalSearchPage";
import { can, useSession } from "../lib/session";
import { RequireStaff } from "./guards";

/**
 * Routes de la console HOMNET (support et administrateurs). L'authentification est commune
 * à tous les profils et déclarée dans `AuthRoutes`.
 */
export function consoleRoutes() {
  return (
    <>
      <Route element={<RequireStaff />}>
        <Route element={<AdminShell />}>
          <Route path="/admin" element={<Navigate to="/admin/tableau-de-bord" replace />} />
          <Route path="/admin/tableau-de-bord" element={<DashboardPage />} />
          <Route path="/admin/notifications" element={<NotificationsPage />} />
          <Route
            path="/admin/recherche"
            element={
              <Guard permission="clients.read">
                <GlobalSearchPage />
              </Guard>
            }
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
          <Route path="/admin/supervision" element={<SupervisionPage />} />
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
  const navigate = useNavigate();
  // Le menu ne propose que les écrans que le profil peut ouvrir (mêmes permissions que les Guard
  // ci-dessus et que l'API) : le support garde les écrans de l'admin, sans les entrées refusées.
  const nav: NavItem[] = [
    { to: "/admin/tableau-de-bord", label: "Tableau de bord", icon: IconGrid },
    { to: "/admin/clients", label: "Clients", icon: IconUsers, hidden: !can(user, "clients.read") },
    {
      to: "/admin/cameras",
      label: "Caméras",
      icon: IconVideo,
      hidden: !can(user, "cameras.read"),
    },
    { to: "/admin/offres", label: "Offres", icon: IconStar, hidden: !can(user, "settings.manage") },
    {
      to: "/admin/archivage",
      label: "Archivage",
      icon: IconArchive,
      hidden: !can(user, "archives.manage"),
    },
    {
      to: "/admin/demandes",
      label: "Demandes",
      icon: IconInbox,
      hidden: !can(user, "exports.validate"),
    },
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
  // Mobile : quatre écrans de suivi en onglets, les autres dans le menu « Plus » (filtrés pareil).
  const mobileTabs = nav
    .filter((item) =>
      ["/admin/tableau-de-bord", "/admin/clients", "/admin/cameras", "/admin/supervision"].includes(
        item.to,
      ),
    )
    .map((item) => (item.to === "/admin/tableau-de-bord" ? { ...item, label: "Accueil" } : item));
  return (
    <AppShellLayout
      section="Administration"
      notificationsPath="/admin/notifications"
      nav={nav}
      mobileTabs={mobileTabs}
      searchPlaceholder="Rechercher un client, une caméra, un fichier…"
      onSearch={
        can(user, "clients.read")
          ? (q) => navigate(`/admin/recherche?q=${encodeURIComponent(q)}`)
          : undefined
      }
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

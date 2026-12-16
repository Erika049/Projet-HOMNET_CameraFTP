import { Anchor, Box, Text } from "@mantine/core";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useClientProfile } from "../../features/portal/hooks";
import { AppShellLayout, type NavItem } from "../AppShellLayout";
import {
  IconCamera,
  IconDashboard,
  IconDownload,
  IconGallery,
  IconStar,
  IconVideo,
} from "../icons";
import { IconHome } from "../ui-icons";
import classes from "./ClientShell.module.css";

/** Rubriques de l'espace client, dans l'ordre des maquettes. */
const NAV: NavItem[] = [
  { to: "/", label: "Tableau de bord", icon: IconDashboard, end: true },
  { to: "/cameras", label: "Mes caméras", icon: IconCamera },
  { to: "/galerie", label: "Galerie", icon: IconGallery },
  { to: "/videos", label: "Vidéos timelapse", icon: IconVideo },
  { to: "/exports", label: "Exports et preuves", icon: IconDownload },
  { to: "/offre", label: "Mon offre", icon: IconStar },
];

/** Barre inférieure mobile (maquette « Tableau de bord — mobile ») ; le reste va sous « Plus ». */
const MOBILE_TABS: NavItem[] = [
  { to: "/", label: "Accueil", icon: IconHome, end: true },
  { to: "/cameras", label: "Caméras", icon: IconCamera },
  { to: "/galerie", label: "Galerie", icon: IconGallery },
  { to: "/videos", label: "Vidéos", icon: IconVideo },
];

export function ClientShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();

  return (
    <AppShellLayout
      section="Espace client"
      nav={NAV}
      mobileTabs={MOBILE_TABS}
      searchPlaceholder="Rechercher une caméra…"
      onSearch={(term) => navigate(`/cameras?q=${encodeURIComponent(term)}`)}
      footer={<SupportCard />}
      notificationsPath="/notifications"
    >
      {children}
    </AppShellLayout>
  );
}

/** Encart « Besoin d'aide ? » : coordonnées du support gérées dans les paramètres HOMNET. */
function SupportCard() {
  const { data: profile } = useClientProfile();
  const email = profile?.support?.email ?? null;
  const phone = profile?.support?.phone ?? null;

  return (
    <Box className={classes.help}>
      <Text size="sm" fw={600} mb={4}>
        Besoin d'aide ?
      </Text>
      {email ? (
        <Anchor href={`mailto:${email}`} size="xs" c="dimmed" display="block">
          {email}
        </Anchor>
      ) : null}
      {phone ? (
        <Anchor href={`tel:${phone.replace(/\s+/g, "")}`} size="xs" c="dimmed" display="block">
          {phone}
        </Anchor>
      ) : null}
      {profile && !email && !phone ? (
        <Text size="xs" c="dimmed">
          Contactez votre interlocuteur HOMNET.
        </Text>
      ) : null}
    </Box>
  );
}

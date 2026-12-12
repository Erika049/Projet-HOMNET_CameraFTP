import {
  AppShell,
  Avatar,
  Box,
  Burger,
  Button,
  Divider,
  Group,
  NavLink as MantineNavLink,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import type { ReactNode } from "react";
import { useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/AuthContext";
import {
  IconBell,
  IconCamera,
  IconDashboard,
  IconDownload,
  IconGallery,
  IconHelp,
  IconLogout,
  IconPlus,
  IconShield,
  IconStar,
  IconVideo,
} from "../icons";
import { BrandLogo } from "./BrandLogo";

const NAV_ITEMS = [
  { to: "/", label: "Tableau de bord", icon: IconDashboard },
  { to: "/cameras", label: "Mes caméras", icon: IconCamera },
  { to: "/galerie", label: "Galerie photos", icon: IconGallery },
  { to: "/videos", label: "Vidéos timelapse", icon: IconVideo },
  { to: "/exports", label: "Exports et preuves", icon: IconDownload },
  { to: "/offre", label: "Mon offre", icon: IconStar },
  { to: "/compte", label: "Mon compte", icon: IconShield },
];

export function ClientShell({ children }: { children: ReactNode }) {
  const { session, signOut } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [opened, setOpened] = useState(false);

  const isActive = (to: string) => (to === "/" ? pathname === "/" : pathname.startsWith(to));

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  return (
    <AppShell
      header={{ height: 64 }}
      navbar={{
        width: 264,
        breakpoint: "md",
        collapsed: { mobile: !opened },
      }}
      padding="lg"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger
              opened={opened}
              onClick={() => setOpened((current) => !current)}
              hiddenFrom="md"
              size="sm"
              aria-label="Ouvrir le menu"
            />
            <BrandLogo />
          </Group>
          <Group gap="md" wrap="nowrap">
            <UnstyledButton
              component={NavLink}
              to="/offre"
              aria-label="Voir mon offre"
              title="Mon offre"
            >
              <Avatar color="orange" radius="xl" size={34}>
                <IconStar size={16} />
              </Avatar>
            </UnstyledButton>
            <UnstyledButton
              aria-label="Notifications"
              title="Notifications"
              style={{
                position: "relative",
                display: "flex",
                color: "var(--mantine-color-gray-7)",
              }}
            >
              <IconBell size={20} />
              <Box
                style={{
                  position: "absolute",
                  top: -2,
                  right: -2,
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: "var(--mantine-color-red-6)",
                }}
              />
            </UnstyledButton>
            <UnstyledButton
              onClick={handleSignOut}
              aria-label="Se déconnecter"
              title="Se déconnecter"
              style={{ display: "flex", color: "var(--mantine-color-gray-7)" }}
            >
              <IconLogout size={20} />
            </UnstyledButton>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="md">
        <AppShell.Section grow style={{ overflowY: "auto" }}>
          <Stack gap={4}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <MantineNavLink
                  key={item.to}
                  component={NavLink}
                  to={item.to}
                  label={item.label}
                  leftSection={<Icon size={18} />}
                  active={isActive(item.to)}
                  variant="light"
                  onClick={() => setOpened(false)}
                />
              );
            })}
          </Stack>
        </AppShell.Section>

        <AppShell.Section>
          <Divider my="md" />
          <Button
            component={NavLink}
            to="/videos/nouvelle"
            leftSection={<IconPlus size={16} />}
            fullWidth
            onClick={() => setOpened(false)}
          >
            Nouvelle vidéo
          </Button>
          <Button
            component={NavLink}
            to="/offre"
            variant="light"
            leftSection={<IconHelp size={16} />}
            fullWidth
            mt="xs"
            onClick={() => setOpened(false)}
          >
            Besoin d'aide ?
          </Button>
          <Divider my="md" />
          <UnstyledButton onClick={handleSignOut} aria-label="Se déconnecter du compte" w="100%">
            <Group gap="sm" wrap="nowrap">
              <Avatar color="blue" radius="xl" size={36}>
                {session?.profile.initials ?? "AK"}
              </Avatar>
              <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                <Text size="sm" fw={600} truncate>
                  {session?.profile.clientName ?? "BTP Ndjock"}
                </Text>
                <Text size="xs" c="dimmed" truncate>
                  {session?.profile.displayName ?? "Awa Kamga"}
                </Text>
              </div>
              <IconLogout size={18} />
            </Group>
          </UnstyledButton>
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main>{children}</AppShell.Main>
    </AppShell>
  );
}

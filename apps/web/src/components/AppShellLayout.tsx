import { Avatar, Box, Group, Menu, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { ROLE_LABELS } from "@camera-ftp/shared";
import type { ComponentType, ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { authApi } from "../lib/api/identity";
import { initials } from "../lib/identity-format";
import { useSession, useSetSession } from "../lib/session";
import { NotificationsBell } from "../features/notifications/NotificationsBell";
import { Brand } from "./Brand";
import { IconLock, IconLogout, IconSearch } from "./ui-icons";
import classes from "./AppShellLayout.module.css";

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ size?: number }>;
  hidden?: boolean;
  /** Actif seulement sur l'adresse exacte (entrée racine d'une section). */
  end?: boolean;
}

interface Props {
  section: string;
  nav: NavItem[];
  children: ReactNode;
  searchPlaceholder?: string;
  /** Remplace le champ de recherche décoratif (ex. recherche globale de la console). */
  searchSlot?: ReactNode;
}

/**
 * Cadre commun de la console et de l'espace client (barre latérale, recherche, cloche, profil),
 * fidèle aux maquettes. Le socle front-end (POR-01) peut le reprendre ou le remplacer.
 */
export function AppShellLayout({ section, nav, children, searchPlaceholder, searchSlot }: Props) {
  const { data: user } = useSession();
  const setSession = useSetSession();
  const navigate = useNavigate();

  async function logout() {
    await authApi.logout().catch(() => undefined);
    setSession(null);
    navigate("/admin/connexion", { replace: true });
  }

  const subtitle = user
    ? user.role === "CLIENT"
      ? `Client · ${user.clientName ?? ""}`
      : `${ROLE_LABELS[user.role]} HOMNET`
    : "";

  return (
    <div className={classes.root}>
      <nav className={classes.sidebar} aria-label="Navigation principale">
        <Box px={6} mb="lg">
          <Brand />
        </Box>
        <Text
          size="xs"
          fw={600}
          c="dimmed"
          tt="uppercase"
          px={10}
          mb={6}
          style={{ letterSpacing: 0.6 }}
        >
          {section}
        </Text>
        <Stack gap={2}>
          {nav
            .filter((item) => !item.hidden)
            .map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) => `${classes.link} ${isActive ? classes.active : ""}`}
              >
                <Icon size={18} />
                <span>{label}</span>
              </NavLink>
            ))}
        </Stack>
        <Box className={classes.footer}>
          <Text size="xs" fw={700}>
            HOMNET · v0.1
          </Text>
          <Text size="xs" c="dimmed">
            Fuseau : Africa/Douala
          </Text>
        </Box>
      </nav>

      <div className={classes.main}>
        <header className={classes.header}>
          {searchSlot ?? (
            <TextInput
              className={classes.search}
              placeholder={searchPlaceholder ?? "Rechercher…"}
              leftSection={<IconSearch size={16} />}
              aria-label="Recherche"
              radius="md"
            />
          )}
          <Group gap="md" wrap="nowrap">
            <NotificationsBell />
            <Box className={classes.divider} />
            <Menu position="bottom-end" width={220}>
              <Menu.Target>
                <UnstyledButton aria-label="Menu du compte">
                  <Group gap={10} wrap="nowrap">
                    <Avatar color="homnet" variant="filled" radius="xl" size={36}>
                      {initials(user?.displayName ?? "")}
                    </Avatar>
                    <Stack gap={0} visibleFrom="sm">
                      <Text size="sm" fw={600} lh={1.2}>
                        {user?.displayName}
                      </Text>
                      <Text size="xs" c="dimmed" lh={1.2}>
                        {subtitle}
                      </Text>
                    </Stack>
                  </Group>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>{user?.login}</Menu.Label>
                <Menu.Item
                  leftSection={<IconLock size={16} />}
                  onClick={() => navigate("/admin/changer-mot-de-passe")}
                >
                  Changer mon mot de passe
                </Menu.Item>
                <Menu.Item
                  color="red"
                  leftSection={<IconLogout size={16} />}
                  onClick={() => void logout()}
                >
                  Se déconnecter
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </header>
        <main className={classes.content}>{children}</main>
      </div>
    </div>
  );
}

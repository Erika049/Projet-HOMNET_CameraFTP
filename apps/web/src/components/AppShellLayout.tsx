import { Avatar, Box, Group, Menu, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { ROLE_LABELS } from "@camera-ftp/shared";
import { useState, type ComponentType, type FormEvent, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { initials } from "../lib/identity-format";
import { AUTH_ROUTES, useSession, useSignOut } from "../lib/session";
import { NotificationsBell } from "../features/notifications/NotificationsBell";
import { Brand } from "./Brand";
import { IconLock, IconLogout, IconMenu, IconSearch } from "./ui-icons";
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
  /** Lance la recherche (touche Entrée). Sans gestionnaire, le champ reste décoratif. */
  onSearch?: (term: string) => void;
  /** Encart du bas de la barre latérale (par défaut : version et fuseau horaire). */
  footer?: ReactNode;
  /**
   * Onglets de la barre inférieure sur mobile (maquette espace client). Les autres entrées de
   * `nav` sont regroupées sous « Plus ». Sans onglets, la barre latérale se replie en ligne.
   */
  mobileTabs?: NavItem[];
  /** Page ouverte par la cloche : /notifications (client) ou /admin/notifications. */
  notificationsPath: string;
  /** Remplace le champ de recherche (ex. recherche globale de la console). */
  searchSlot?: ReactNode;
}

/**
 * Cadre commun de la console et de l'espace client (barre latérale, recherche, cloche, profil),
 * fidèle aux maquettes. Le socle front-end (POR-01) peut le reprendre ou le remplacer.
 */
export function AppShellLayout({
  section,
  nav,
  children,
  searchPlaceholder,
  onSearch,
  footer,
  mobileTabs,
  notificationsPath,
  searchSlot,
}: Props) {
  const { data: user } = useSession();
  const navigate = useNavigate();
  const logout = useSignOut();
  const { pathname } = useLocation();
  const [term, setTerm] = useState("");
  const visibleNav = nav.filter((item) => !item.hidden);
  const tabs = mobileTabs?.filter((item) => !item.hidden);
  const moreItems = tabs
    ? visibleNav.filter((item) => !tabs.some((tab) => tab.to === item.to))
    : [];

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = term.trim();
    if (value && onSearch) onSearch(value);
  };

  const subtitle = user
    ? user.role === "CLIENT"
      ? `Client · ${user.clientName ?? ""}`
      : `${ROLE_LABELS[user.role]} HOMNET`
    : "";

  return (
    <div className={classes.root} data-tabs={tabs ? "" : undefined}>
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
          {visibleNav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `${classes.link} ${isActive ? classes.active : ""}`}
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </Stack>
        {footer ?? (
          <Box className={classes.footer}>
            <Text size="xs" fw={700}>
              HOMNET · v0.1
            </Text>
            <Text size="xs" c="dimmed">
              Fuseau : Africa/Douala
            </Text>
          </Box>
        )}
      </nav>

      <div className={classes.main}>
        <header className={classes.header}>
          {tabs ? (
            <Box className={classes.mobileBrand}>
              <Brand />
            </Box>
          ) : null}
          {searchSlot ?? (onSearch ? (
            <form className={classes.search} role="search" onSubmit={submitSearch}>
              <TextInput
                type="search"
                placeholder={searchPlaceholder ?? "Rechercher…"}
                leftSection={<IconSearch size={16} />}
                aria-label="Recherche"
                radius="md"
                value={term}
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setTerm(value);
                }}
              />
            </form>
          ) : (
            <TextInput
              className={classes.search}
              placeholder={searchPlaceholder ?? "Rechercher…"}
              leftSection={<IconSearch size={16} />}
              aria-label="Recherche"
              radius="md"
            />
          ))}
          <Group gap="md" wrap="nowrap">
            <NotificationsBell to={notificationsPath} />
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
                  onClick={() => navigate(AUTH_ROUTES.CHANGE_PASSWORD)}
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

      {tabs ? (
        <nav className={classes.tabbar} aria-label="Navigation mobile">
          {tabs.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `${classes.tab} ${isActive ? classes.tabActive : ""}`}
            >
              <Icon size={22} />
              <span>{label}</span>
            </NavLink>
          ))}
          {moreItems.length > 0 ? (
            <Menu position="top-end" width={220}>
              <Menu.Target>
                <UnstyledButton
                  className={`${classes.tab} ${
                    moreItems.some((item) => pathname.startsWith(item.to)) ? classes.tabActive : ""
                  }`}
                  aria-label="Plus de rubriques"
                >
                  <IconMenu size={22} />
                  <span>Plus</span>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                {moreItems.map(({ to, label, icon: Icon }) => (
                  <Menu.Item key={to} leftSection={<Icon size={16} />} onClick={() => navigate(to)}>
                    {label}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

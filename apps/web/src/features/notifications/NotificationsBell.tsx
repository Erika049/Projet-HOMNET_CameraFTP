import { ActionIcon, Indicator } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { IconBell } from "../../components/ui-icons";
import { notificationsApi } from "../../lib/api/identity";

/** Clé commune : toute action sur une notification rafraîchit la cloche et la page. */
export const NOTIFICATIONS_KEY = ["notifications"] as const;

/** Nombre affiché sur la cloche, plafonné pour rester lisible. */
export function unreadBadge(unread: number): string {
  return unread > 99 ? "99+" : String(unread);
}

/**
 * Cloche (NOT-01) : nombre de notifications non lues, du portail (client) ou de la console
 * HOMNET ; un clic ouvre la page Notifications.
 */
export function NotificationsBell({ to }: { to: string }) {
  const { data } = useQuery({
    queryKey: [...NOTIFICATIONS_KEY, "unread-count"],
    queryFn: () => notificationsApi.list(1, 1),
    refetchInterval: 60_000,
  });
  const unread = data?.unread ?? 0;

  return (
    <Indicator
      disabled={unread === 0}
      label={unreadBadge(unread)}
      color="red"
      size={18}
      offset={4}
      fw={700}
      fz={10}
    >
      <ActionIcon
        component={Link}
        to={to}
        variant="subtle"
        color="gray"
        size="lg"
        aria-label={
          unread === 0
            ? "Notifications : aucune non lue"
            : `Notifications : ${unread} non lue${unread > 1 ? "s" : ""}`
        }
      >
        <IconBell size={20} />
      </ActionIcon>
    </Indicator>
  );
}

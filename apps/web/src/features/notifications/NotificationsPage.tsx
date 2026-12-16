import {
  Box,
  Button,
  Group,
  Pagination,
  Paper,
  SegmentedControl,
  Stack,
  Text,
  VisuallyHidden,
} from "@mantine/core";
import type { PortalNotification } from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconBell } from "../../components/ui-icons";
import { notificationsApi } from "../../lib/api/identity";
import { formatDateTime } from "../../lib/identity-format";
import { NOTIFICATIONS_KEY } from "./NotificationsBell";

const LIMIT = 20;
type Filter = "all" | "unread";

/**
 * Page Notifications (NOT-01), ouverte par la cloche : notifications du portail pour un
 * client, de la console pour le support et les administrateurs.
 */
export function NotificationsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: [...NOTIFICATIONS_KEY, "page", filter, page],
    queryFn: () => notificationsApi.list(page, LIMIT, filter === "unread"),
    refetchInterval: 60_000,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
  const markRead = useMutation({ mutationFn: notificationsApi.markRead, onSuccess: refresh });
  const markAll = useMutation({
    mutationFn: notificationsApi.markAllRead,
    onSuccess: async () => {
      setPage(1);
      await refresh();
    },
  });

  const unread = list.data?.unread ?? 0;
  const pages = list.data ? Math.ceil(list.data.total / LIMIT) : 0;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Notifications"
        subtitle={
          list.data
            ? unread === 0
              ? "Toutes vos notifications sont lues."
              : `${unread} notification${unread > 1 ? "s" : ""} non lue${unread > 1 ? "s" : ""}`
            : undefined
        }
        action={
          <Button
            variant="light"
            onClick={() => markAll.mutate()}
            loading={markAll.isPending}
            disabled={unread === 0}
          >
            Tout marquer comme lu
          </Button>
        }
      />

      <SegmentedControl
        w="fit-content"
        value={filter}
        onChange={(value) => {
          setFilter(value as Filter);
          setPage(1);
        }}
        data={[
          { value: "all", label: "Toutes" },
          { value: "unread", label: "Non lues" },
        ]}
        aria-label="Filtrer les notifications"
      />

      {markAll.isError || markRead.isError ? (
        <Text size="sm" c="red" role="alert">
          {(markAll.error ?? markRead.error)?.message ??
            "La notification n'a pas pu être marquée comme lue."}
        </Text>
      ) : null}

      {list.isPending ? (
        <LoadingState label="Chargement des notifications" />
      ) : list.isError ? (
        <ErrorState message={list.error.message} onRetry={() => void list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <Paper withBorder radius="md" p="xl">
          <Stack align="center" gap="xs">
            <IconBell size={28} color="var(--mantine-color-gray-5)" />
            <Text fw={600}>
              {filter === "unread" ? "Aucune notification non lue" : "Aucune notification"}
            </Text>
            <Text size="sm" c="dimmed" ta="center">
              Les alertes de vos caméras, vidéos et abonnement apparaîtront ici.
            </Text>
          </Stack>
        </Paper>
      ) : (
        <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
          <Stack gap={0} component="ul" m={0} p={0} style={{ listStyle: "none" }}>
            {list.data.items.map((notification) => (
              <NotificationRow
                key={notification.id}
                notification={notification}
                onRead={() => markRead.mutate(notification.id)}
                reading={markRead.isPending && markRead.variables === notification.id}
              />
            ))}
          </Stack>
        </Paper>
      )}

      {pages > 1 ? (
        <Group justify="center">
          <Pagination total={pages} value={page} onChange={setPage} size="sm" />
        </Group>
      ) : null}
    </Stack>
  );
}

function NotificationRow({
  notification,
  onRead,
  reading,
}: {
  notification: PortalNotification;
  onRead: () => void;
  reading: boolean;
}) {
  const unread = notification.readAt === null;
  return (
    <Box
      component="li"
      px="lg"
      py="md"
      style={{
        borderBottom: "1px solid var(--mantine-color-gray-2)",
        background: unread ? "var(--mantine-color-homnet-0)" : undefined,
      }}
    >
      <Group justify="space-between" align="flex-start" wrap="nowrap" gap="md">
        <Group align="flex-start" wrap="nowrap" gap="sm" style={{ minWidth: 0 }}>
          <Box
            mt={7}
            w={8}
            h={8}
            style={{
              flex: "none",
              borderRadius: "50%",
              background: unread ? "var(--mantine-color-homnet-6)" : "transparent",
            }}
            aria-hidden
          />
          <Box style={{ minWidth: 0 }}>
            <Text size="sm" fw={unread ? 700 : 500}>
              {notification.subject}
              {unread ? <VisuallyHidden> (non lue)</VisuallyHidden> : null}
            </Text>
            <Text size="sm" c="dimmed" mt={2} style={{ whiteSpace: "pre-line" }}>
              {notification.body}
            </Text>
            <Text size="xs" c="dimmed" mt={6}>
              {formatDateTime(notification.createdAt)}
            </Text>
          </Box>
        </Group>
        {unread ? (
          <Button
            variant="subtle"
            size="xs"
            onClick={onRead}
            loading={reading}
            style={{ flex: "none" }}
            aria-label={`Marquer comme lue : ${notification.subject}`}
          >
            Marquer comme lue
          </Button>
        ) : null}
      </Group>
    </Box>
  );
}

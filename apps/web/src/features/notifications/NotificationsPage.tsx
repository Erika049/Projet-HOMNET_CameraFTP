import {
  ActionIcon,
  Box,
  Button,
  Group,
  Modal,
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
import { IconBell, IconTrash } from "../../components/ui-icons";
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
  const [confirmAll, setConfirmAll] = useState(false);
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

  const remove = useMutation({
    mutationFn: notificationsApi.remove,
    onSuccess: async () => {
      // Dernière notification d'une page vidée : retour à la page précédente.
      if (list.data && list.data.items.length === 1 && page > 1) setPage(page - 1);
      await refresh();
    },
  });
  const removeAll = useMutation({
    mutationFn: notificationsApi.removeAll,
    onSuccess: async () => {
      setConfirmAll(false);
      setPage(1);
      await refresh();
    },
  });

  const unread = list.data?.unread ?? 0;
  const pages = list.data ? Math.ceil(list.data.total / LIMIT) : 0;
  const empty = !list.data || (list.data.total === 0 && filter === "all");
  const failure = markAll.error ?? markRead.error ?? remove.error;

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
          <Group gap="sm" wrap="wrap">
            <Button
              variant="light"
              onClick={() => markAll.mutate()}
              loading={markAll.isPending}
              disabled={unread === 0}
            >
              Tout marquer comme lu
            </Button>
            <Button
              variant="default"
              color="red"
              leftSection={<IconTrash size={16} />}
              onClick={() => setConfirmAll(true)}
              disabled={empty}
            >
              Tout supprimer
            </Button>
          </Group>
        }
      />

      <Modal
        opened={confirmAll}
        onClose={() => setConfirmAll(false)}
        title={<Text fw={700}>Supprimer toutes les notifications ?</Text>}
        radius="lg"
        centered
      >
        <Stack gap="md">
          <Text size="sm" c="dimmed">
            Toutes vos notifications, lues ou non, seront retirées de cette page et de la cloche.
            Cette action est définitive.
          </Text>
          {removeAll.isError ? (
            <Text size="sm" c="red" role="alert">
              {removeAll.error.message}
            </Text>
          ) : null}
          <Group justify="flex-end" gap="sm">
            <Button
              variant="default"
              onClick={() => setConfirmAll(false)}
              disabled={removeAll.isPending}
            >
              Annuler
            </Button>
            <Button color="red" onClick={() => removeAll.mutate()} loading={removeAll.isPending}>
              Tout supprimer
            </Button>
          </Group>
        </Stack>
      </Modal>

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

      {failure ? (
        <Text size="sm" c="red" role="alert">
          {failure.message || "L'opération sur la notification a échoué."}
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
                onRemove={() => remove.mutate(notification.id)}
                removing={remove.isPending && remove.variables === notification.id}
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
  onRemove,
  removing,
}: {
  notification: PortalNotification;
  onRead: () => void;
  reading: boolean;
  onRemove: () => void;
  removing: boolean;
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
        <Group gap={4} wrap="nowrap" style={{ flex: "none" }}>
          {unread ? (
            <Button
              variant="subtle"
              size="xs"
              onClick={onRead}
              loading={reading}
              aria-label={`Marquer comme lue : ${notification.subject}`}
            >
              Marquer comme lue
            </Button>
          ) : null}
          <ActionIcon
            variant="subtle"
            color="gray"
            size="lg"
            onClick={onRemove}
            loading={removing}
            aria-label={`Supprimer : ${notification.subject}`}
            title="Supprimer"
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Group>
      </Group>
    </Box>
  );
}

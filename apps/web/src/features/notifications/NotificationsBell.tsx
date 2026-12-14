import {
  ActionIcon,
  Indicator,
  Popover,
  ScrollArea,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { IconBell } from "../../components/ui-icons";
import { notificationsApi } from "../../lib/api/identity";
import { formatShort } from "../../lib/identity-format";

/** Cloche : notifications du portail (client) ou de la console HOMNET (NOT-01). */
export function NotificationsBell() {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => notificationsApi.list(1, 15),
    refetchInterval: 60_000,
  });
  const markRead = useMutation({
    mutationFn: notificationsApi.markRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const unread = data?.unread ?? 0;

  return (
    <Popover width={340} position="bottom-end" shadow="md">
      <Popover.Target>
        <Indicator disabled={unread === 0} color="red" size={8} offset={6}>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="lg"
            aria-label={`Notifications (${unread} non lues)`}
          >
            <IconBell size={20} />
          </ActionIcon>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Text
          fw={600}
          size="sm"
          px="md"
          py="sm"
          style={{ borderBottom: "1px solid var(--mantine-color-gray-2)" }}
        >
          Notifications
        </Text>
        <ScrollArea.Autosize mah={360}>
          {data?.items.length ? (
            <Stack gap={0}>
              {data.items.map((n) => (
                <UnstyledButton
                  key={n.id}
                  px="md"
                  py="sm"
                  onClick={() => !n.readAt && markRead.mutate(n.id)}
                  style={{
                    borderBottom: "1px solid var(--mantine-color-gray-1)",
                    background: n.readAt ? undefined : "var(--mantine-color-homnet-0)",
                  }}
                >
                  <Text size="sm" fw={n.readAt ? 500 : 700}>
                    {n.subject}
                  </Text>
                  <Text size="xs" c="dimmed" lineClamp={2}>
                    {n.body}
                  </Text>
                  <Text size="xs" c="dimmed" mt={2}>
                    {formatShort(n.createdAt)}
                  </Text>
                </UnstyledButton>
              ))}
            </Stack>
          ) : (
            <Text size="sm" c="dimmed" p="md">
              Aucune notification.
            </Text>
          )}
        </ScrollArea.Autosize>
      </Popover.Dropdown>
    </Popover>
  );
}

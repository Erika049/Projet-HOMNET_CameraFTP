import { Badge } from "@mantine/core";
import { CLIENT_STATUS_LABELS, type ClientStatus } from "@camera-ftp/shared";
import { formatDate } from "../lib/identity-format";

const COLORS: Record<ClientStatus, string> = {
  ACTIVE: "teal",
  DEACTIVATED: "gray",
  TERMINATING: "orange",
  TERMINATED: "red",
};

export function ClientStatusBadge({
  status,
  accessEndsAt,
}: {
  status: ClientStatus;
  accessEndsAt?: string | null;
}) {
  const label =
    status === "TERMINATING" && accessEndsAt
      ? `Résiliation · accès jusqu'au ${formatDate(accessEndsAt).slice(0, 5)}`
      : CLIENT_STATUS_LABELS[status];
  return (
    <Badge
      color={COLORS[status]}
      variant="light"
      radius="xl"
      tt="none"
      fw={600}
      leftSection="●"
      styles={{ section: { fontSize: 8 } }}
    >
      {label}
    </Badge>
  );
}

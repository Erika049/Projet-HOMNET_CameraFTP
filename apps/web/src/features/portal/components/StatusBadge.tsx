import { Badge } from "@mantine/core";
import type { CameraStatus, OfferStatus } from "../types";

const CAMERA_STATUS: Record<CameraStatus, { label: string; color: string }> = {
  active: { label: "Active", color: "green" },
  pending: { label: "En attente", color: "gray" },
  offline: { label: "Hors ligne", color: "red" },
  suspended: { label: "Suspendue", color: "orange" },
  unassigned: { label: "Désassociée", color: "gray" },
};

const OFFER_STATUS: Record<OfferStatus, { label: string; color: string }> = {
  active: { label: "Active", color: "green" },
  grace: { label: "Période de grâce", color: "orange" },
  expired: { label: "Expirée", color: "red" },
  suspended: { label: "Suspendue", color: "orange" },
  cancelled: { label: "Résiliée", color: "gray" },
};

function Dot() {
  return (
    <span
      style={{
        width: 6,
        height: 6,
        borderRadius: "50%",
        backgroundColor: "currentColor",
        display: "inline-block",
      }}
    />
  );
}

export function CameraStatusBadge({ status }: { status: CameraStatus }) {
  const config = CAMERA_STATUS[status];
  return (
    <Badge variant="light" color={config.color} size="sm" radius="sm" leftSection={<Dot />}>
      {config.label}
    </Badge>
  );
}

export function OfferStatusBadge({ status }: { status: OfferStatus }) {
  const config = OFFER_STATUS[status];
  return (
    <Badge variant="light" color={config.color} size="sm" radius="sm">
      {config.label}
    </Badge>
  );
}

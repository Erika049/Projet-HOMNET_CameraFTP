import { Badge } from "@mantine/core";
import type {
  CameraStatus,
  EvidenceProtectionStatus,
  ExportStatus,
  OfferStatus,
  VideoStatus,
} from "../types";

const CAMERA_STATUS: Record<CameraStatus, { label: string; color: string }> = {
  active: { label: "Active", color: "green" },
  pending: { label: "En attente", color: "gray" },
  offline: { label: "Hors ligne", color: "red" },
  suspended: { label: "Suspendue", color: "orange" },
};

const OFFER_STATUS: Record<OfferStatus, { label: string; color: string }> = {
  active: { label: "Active", color: "green" },
  grace: { label: "Période de grâce", color: "orange" },
  expired: { label: "Expirée", color: "red" },
  suspended: { label: "Suspendue", color: "orange" },
  cancelled: { label: "Résiliée", color: "gray" },
};

const VIDEO_STATUS: Record<VideoStatus, { label: string; color: string }> = {
  PENDING: { label: "En attente", color: "gray" },
  PROCESSING: { label: "En cours", color: "blue" },
  COMPLETED: { label: "Terminée", color: "green" },
  COMPLETED_WITH_WARNINGS: { label: "Terminée avec avertissement", color: "yellow" },
  FAILED: { label: "Échec", color: "red" },
  CANCELLED: { label: "Annulée", color: "gray" },
};

const EXPORT_STATUS: Record<ExportStatus, { label: string; color: string }> = {
  pending_validation: { label: "En attente de validation", color: "orange" },
  preparing: { label: "Préparation en cours", color: "blue" },
  ready: { label: "Prêt", color: "green" },
  rejected: { label: "Refusé", color: "red" },
  expired: { label: "Expiré", color: "gray" },
  failed: { label: "Échec", color: "red" },
};

const PROTECTION_STATUS: Record<EvidenceProtectionStatus, { label: string; color: string }> = {
  pending_validation: { label: "En attente de validation", color: "orange" },
  active: { label: "Active", color: "green" },
  renewal_pending: { label: "Renouvellement en attente", color: "blue" },
  rejected: { label: "Refusée", color: "red" },
  expired: { label: "Expirée", color: "gray" },
  ended: { label: "Terminée", color: "gray" },
};

/** Libellés affichés, réutilisés pour trier les listes selon ce que voit le client (PH-14). */
export const videoStatusLabel = (status: VideoStatus) => VIDEO_STATUS[status].label;
export const exportStatusLabel = (status: ExportStatus) => EXPORT_STATUS[status].label;
export const protectionStatusLabel = (status: EvidenceProtectionStatus) =>
  PROTECTION_STATUS[status].label;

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

export function VideoStatusBadge({ status }: { status: VideoStatus }) {
  const config = VIDEO_STATUS[status];
  return (
    <Badge variant="light" color={config.color} size="sm" radius="sm">
      {config.label}
    </Badge>
  );
}

export function ExportStatusBadge({ status }: { status: ExportStatus }) {
  const config = EXPORT_STATUS[status];
  return (
    <Badge variant="light" color={config.color} size="sm" radius="sm">
      {config.label}
    </Badge>
  );
}

export function EvidenceProtectionStatusBadge({ status }: { status: EvidenceProtectionStatus }) {
  const config = PROTECTION_STATUS[status];
  return (
    <Badge variant="light" color={config.color} size="sm" radius="sm">
      {config.label}
    </Badge>
  );
}

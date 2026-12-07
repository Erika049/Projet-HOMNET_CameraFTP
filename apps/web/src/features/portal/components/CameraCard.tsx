import { Button, Card, Group, Stack, Text } from "@mantine/core";
import { Link } from "react-router-dom";
import { IconGallery, IconVideo } from "../../../components/icons";
import { formatElapsed, formatFrequencyLabel } from "../../../lib/format";
import type { PortalCamera } from "../types";
import { CameraPreview } from "./CameraPreview";
import { CameraStatusBadge } from "./StatusBadge";

function warningFor(camera: PortalCamera): string | null {
  if (camera.status === "offline" && camera.lastImageAt) {
    return `Aucune image depuis ${formatElapsed(camera.lastImageAt)}.`;
  }
  if (camera.status === "pending") {
    return "En attente de la première image.";
  }
  return null;
}

export function CameraCard({ camera }: { camera: PortalCamera }) {
  const warning = warningFor(camera);

  return (
    <Card withBorder radius="md" padding="md">
      <Card.Section>
        <CameraPreview camera={camera} height={132} />
      </Card.Section>
      <Stack gap="xs" mt="sm">
        <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
          <Text fw={600} size="sm" style={{ flex: 1 }}>
            {camera.name}
          </Text>
          <CameraStatusBadge status={camera.status} />
        </Group>
        <Text size="xs" c="dimmed">
          {camera.location}
        </Text>
        <Group justify="space-between">
          <Text size="sm" c="dimmed">
            Fréquence
          </Text>
          <Text size="sm" fw={600}>
            {formatFrequencyLabel(camera.frequencySeconds)}
          </Text>
        </Group>
        {warning ? (
          <Text size="xs" c="orange.8">
            {warning}
          </Text>
        ) : null}
        <Group justify="space-between" mt={4}>
          <Button
            variant="default"
            size="xs"
            leftSection={<IconGallery size={16} />}
            component={Link}
            to={`/galerie?camera=${camera.id}`}
          >
            Galerie
          </Button>
          {camera.hasImages ? (
            <Button
              variant="subtle"
              size="xs"
              leftSection={<IconVideo size={16} />}
              component={Link}
              to={`/videos/nouvelle?camera=${camera.id}`}
            >
              Timelapse
            </Button>
          ) : (
            <Button
              variant="subtle"
              size="xs"
              leftSection={<IconVideo size={16} />}
              disabled
              title="Aucune image disponible"
            >
              Timelapse
            </Button>
          )}
        </Group>
      </Stack>
    </Card>
  );
}

import { Alert, Box, Button, Grid, Group, Modal, Paper, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { IconChevronLeft, IconChevronRight, IconDownload } from "../../../components/icons";
import { formatBytes, formatDate, formatDateTime, formatNumber } from "../../../lib/format";
import type { PortalImage } from "../types";
import { CameraImage } from "./CameraImage";

interface ImageViewerProps {
  image: PortalImage;
  index: number;
  total: number;
  globalIndex: number;
  globalTotal: number;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onDownload: (image: PortalImage) => Promise<void>;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <Group justify="space-between" gap="sm" wrap="nowrap">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} ta="right">
        {value}
      </Text>
    </Group>
  );
}

export function ImageViewer({
  image,
  index,
  total,
  globalIndex,
  globalTotal,
  onClose,
  onPrevious,
  onNext,
  onDownload,
}: ImageViewerProps) {
  const [downloadStatus, setDownloadStatus] = useState<"idle" | "loading" | "success" | "error">(
    "idle",
  );
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    setDownloadStatus("idle");
    setDownloadError(null);
  }, [image.id]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onPrevious();
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        onNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onPrevious, onNext]);

  const handleDownload = async () => {
    setDownloadStatus("loading");
    setDownloadError(null);
    try {
      await onDownload(image);
      setDownloadStatus("success");
    } catch (error) {
      setDownloadStatus("error");
      setDownloadError(
        error instanceof Error
          ? error.message
          : "Le téléchargement a échoué. Réessayez dans un instant.",
      );
    }
  };

  return (
    <Modal
      opened
      onClose={onClose}
      size="xl"
      centered
      title={`Galerie › ${image.cameraName}`}
      closeButtonProps={{ "aria-label": "Fermer" }}
    >
      <Stack gap="md">
        <Box
          style={{
            position: "relative",
            aspectRatio: "16 / 9",
            overflow: "hidden",
            borderRadius: 8,
            background: "#0b1220",
          }}
        >
          <CameraImage
            imageId={image.id}
            alt={`${image.cameraName}, ${formatDateTime(image.capturedAt)}`}
            fit="contain"
            lazy={false}
          />
          <Box
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, transparent 60%, rgba(0,0,0,0.65) 100%)",
            }}
          />
          <Box style={{ position: "absolute", left: 12, right: 12, bottom: 10 }}>
            <Text c="white" fw={700} size="sm">
              {image.cameraName}
            </Text>
            <Text c="gray.3" size="xs">
              {formatDateTime(image.capturedAt)}
            </Text>
          </Box>
        </Box>

        <Group justify="space-between" gap="sm">
          <Button
            variant="default"
            leftSection={<IconChevronLeft size={16} />}
            onClick={onPrevious}
            disabled={index === 0}
          >
            Image précédente
          </Button>
          <Text size="sm" c="dimmed" ta="center">
            Image {formatNumber(globalIndex)} / {formatNumber(globalTotal)} · touches ← → pour
            naviguer
          </Text>
          <Button
            variant="default"
            rightSection={<IconChevronRight size={16} />}
            onClick={onNext}
            disabled={index >= total - 1}
          >
            Image suivante
          </Button>
        </Group>

        <Grid gap="md">
          <Grid.Col span={{ base: 12, md: 7 }}>
            <Paper withBorder radius="md" p="md">
              <Text fw={700} mb="sm">
                Informations
              </Text>
              <Stack gap="xs">
                <InfoRow label="Caméra" value={image.cameraName} />
                <InfoRow label="Capture (caméra)" value={formatDateTime(image.capturedAt)} />
                <InfoRow label="Réception" value={formatDateTime(image.receivedAt)} />
                <InfoRow
                  label="Format"
                  value={`${image.format} · ${image.width} × ${image.height}`}
                />
                <InfoRow label="Taille" value={formatBytes(image.sizeBytes)} />
                <InfoRow label="Disponible jusqu'au" value={formatDate(image.availableUntil)} />
              </Stack>
            </Paper>
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 5 }}>
            <Paper withBorder radius="md" p="md">
              <Text fw={700} mb="sm">
                Téléchargement
              </Text>
              <Button
                fullWidth
                leftSection={<IconDownload size={16} />}
                onClick={handleDownload}
                loading={downloadStatus === "loading"}
              >
                Télécharger l'original
              </Button>
              {downloadStatus === "success" ? (
                <Text size="xs" c="green" mt="xs">
                  Téléchargement préparé. Le lien sécurisé reste valable 5 minutes.
                </Text>
              ) : null}
              {downloadStatus === "error" && downloadError ? (
                <Alert color="red" variant="light" mt="xs">
                  {downloadError}
                </Alert>
              ) : null}
              {downloadStatus === "idle" ? (
                <Text size="xs" c="dimmed" mt="xs">
                  Lien de téléchargement sécurisé, valable 5 minutes.
                </Text>
              ) : null}
            </Paper>
          </Grid.Col>
        </Grid>
      </Stack>
    </Modal>
  );
}

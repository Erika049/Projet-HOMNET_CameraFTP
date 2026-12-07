import {
  Alert,
  Button,
  Center,
  Group,
  Paper,
  Progress,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconAlert, IconVideo } from "../../components/icons";
import { StatCard } from "../../features/portal/components/StatCard";
import { VideoStatusBadge } from "../../features/portal/components/StatusBadge";
import { useOffer, useVideos } from "../../features/portal/hooks";
import type { VideoRequest, VideoStatus } from "../../features/portal/types";
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatDuration,
  formatTimeShort,
} from "../../lib/format";

type VideoFilter = "all" | VideoStatus;

const STATUS_OPTIONS: { value: VideoFilter; label: string }[] = [
  { value: "all", label: "Tous les statuts" },
  { value: "pending", label: "En attente" },
  { value: "processing", label: "En cours" },
  { value: "completed", label: "Terminée" },
  { value: "completed_with_warning", label: "Terminée avec avertissement" },
  { value: "failed", label: "Échec" },
  { value: "cancelled", label: "Annulée" },
];

function isActive(video: VideoRequest): boolean {
  return video.status === "pending" || video.status === "processing";
}

function formatPeriod(video: VideoRequest): string {
  const from = new Date(video.from);
  const to = new Date(video.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "—";

  const sameDay = from.toDateString() === to.toDateString();
  if (sameDay) {
    return `${formatDate(video.from)} · ${formatTimeShort(video.from)} – ${formatTimeShort(
      video.to,
    )}`;
  }
  return `${formatDate(video.from)} → ${formatDate(video.to)}`;
}

function progressLabel(video: VideoRequest): string | null {
  if (video.status === "processing") return `En cours · ${video.progressPercent} %`;
  if (video.status === "pending") return "En attente de démarrage";
  return null;
}

export function VideosPage() {
  const videos = useVideos();
  const offer = useOffer();
  const [statusFilter, setStatusFilter] = useState<VideoFilter>("all");
  const [cameraFilter, setCameraFilter] = useState("all");

  const cameraOptions = useMemo(() => {
    const cameras = new Map<string, string>();
    for (const video of videos.data ?? []) {
      cameras.set(video.cameraId, video.cameraName);
    }
    return [
      { value: "all", label: "Toutes les caméras" },
      ...[...cameras.entries()].map(([value, label]) => ({ value, label })),
    ];
  }, [videos.data]);

  const filteredVideos = useMemo(() => {
    return (videos.data ?? []).filter((video) => {
      const statusMatches = statusFilter === "all" || video.status === statusFilter;
      const cameraMatches = cameraFilter === "all" || video.cameraId === cameraFilter;
      return statusMatches && cameraMatches;
    });
  }, [cameraFilter, statusFilter, videos.data]);

  if (videos.isPending || offer.isPending) {
    return <LoadingState label="Chargement de vos vidéos…" />;
  }

  if (videos.isError || offer.isError || !videos.data || !offer.data) {
    return (
      <ErrorState
        message="Impossible de charger vos vidéos."
        onRetry={() => {
          void videos.refetch();
          void offer.refetch();
        }}
      />
    );
  }

  const activeCount = videos.data.filter(isActive).length;
  const maxVideos = offer.data.maxVideos;
  const maxConcurrent = offer.data.concurrentGenerations;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Mes vidéos"
        subtitle="Suivez vos générations et retrouvez les vidéos disponibles."
        action={
          <Button component={Link} to="/videos/nouvelle" leftSection={<IconVideo size={16} />}>
            Nouvelle vidéo
          </Button>
        }
      />

      <SimpleGrid cols={{ base: 1, sm: 2, xl: 4 }} spacing="md">
        <StatCard
          label="Vidéos conservées"
          value={`${videos.data.length}${maxVideos === null ? "" : ` / ${maxVideos}`}`}
          hint="Quota de votre offre"
        />
        <StatCard
          label="Générations actives"
          value={`${activeCount}${maxConcurrent === null ? "" : ` / ${maxConcurrent}`}`}
          hint="En attente ou en cours"
        />
        <StatCard label="Durée maximale" value="24 h" hint="Par vidéo" />
        <StatCard label="Cadences disponibles" value="5 à 25 i/s" hint="Choisies à la création" />
      </SimpleGrid>

      <Paper withBorder radius="md" p="md">
        <Group justify="space-between" align="flex-end" gap="md" wrap="wrap">
          <Group gap="sm" align="flex-end" wrap="wrap">
            <Select
              label="Statut"
              data={STATUS_OPTIONS}
              value={statusFilter}
              onChange={(value) => setStatusFilter((value as VideoFilter | null) ?? "all")}
              allowDeselect={false}
              w={240}
            />
            <Select
              label="Caméra"
              data={cameraOptions}
              value={cameraFilter}
              onChange={(value) => setCameraFilter(value ?? "all")}
              allowDeselect={false}
              w={220}
            />
          </Group>
          <Button variant="default" onClick={() => void videos.refetch()}>
            Actualiser
          </Button>
        </Group>

        <Group justify="space-between" align="center" mt="lg" mb="sm">
          <Title order={3}>File de génération</Title>
          <Text size="sm" c="dimmed">
            {filteredVideos.length} vidéo{filteredVideos.length > 1 ? "s" : ""}
          </Text>
        </Group>

        {filteredVideos.length === 0 ? (
          <Center py="xl">
            <Stack align="center" gap="xs">
              <IconVideo size={28} />
              <Text fw={600}>Aucune vidéo ne correspond à ces filtres.</Text>
              <Text size="sm" c="dimmed">
                Modifiez le statut ou la caméra pour retrouver vos vidéos.
              </Text>
            </Stack>
          </Center>
        ) : (
          <Table.ScrollContainer minWidth={980}>
            <Table verticalSpacing="sm" highlightOnHover>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Vidéo</Table.Th>
                  <Table.Th>Période</Table.Th>
                  <Table.Th>Cadence</Table.Th>
                  <Table.Th>État</Table.Th>
                  <Table.Th>Durée · Taille</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {filteredVideos.map((video) => {
                  const active = isActive(video);
                  const progress = progressLabel(video);
                  return (
                    <Table.Tr key={video.id}>
                      <Table.Td>
                        <Text size="sm" fw={600}>
                          {video.name}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {video.cameraName} · créée le {formatDateTime(video.createdAt)}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{formatPeriod(video)}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{video.cadence} i/s</Text>
                      </Table.Td>
                      <Table.Td>
                        <Stack gap={4}>
                          <VideoStatusBadge status={video.status} />
                          {active ? (
                            <Stack gap={2} w={180}>
                              <Progress
                                value={video.progressPercent}
                                size="xs"
                                color={video.status === "processing" ? "blue" : "gray"}
                              />
                              <Text size="xs" c="dimmed">
                                {progress}
                              </Text>
                            </Stack>
                          ) : null}
                          {video.warning ? (
                            <Group gap={4} align="flex-start" wrap="nowrap">
                              <IconAlert size={14} />
                              <Text size="xs" c={video.status === "failed" ? "red" : "orange"}>
                                {video.warning}
                              </Text>
                            </Group>
                          ) : null}
                        </Stack>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">
                          {video.sizeBytes !== null
                            ? `${formatDuration(video.durationSeconds)} · ${formatBytes(
                                video.sizeBytes,
                              )}`
                            : "—"}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        )}
      </Paper>

      <Alert color="blue" variant="light" icon={<IconVideo size={18} />}>
        La régénération est possible uniquement si les images de la période sont encore conservées.
        Supprimer une vidéo ne touche jamais aux images originales.
      </Alert>
    </Stack>
  );
}

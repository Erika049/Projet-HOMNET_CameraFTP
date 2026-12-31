import {
  ActionIcon,
  Alert,
  Box,
  Button,
  Center,
  Group,
  Modal,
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
import {
  IconAlert,
  IconDownload,
  IconPlay,
  IconRefresh,
  IconTrash,
  IconVideo,
} from "../../components/icons";
import { StatCard } from "../../features/portal/components/StatCard";
import { VideoStatusBadge, videoStatusLabel } from "../../features/portal/components/StatusBadge";
import { SortableTh, sortRows } from "../../components/SortableTh";
import type { SortState } from "@camera-ftp/shared";
import { downloadVideo } from "../../features/portal/downloads";
import {
  isOfferLoadFailure,
  retentionDaysOf,
  useDeleteVideo,
  useOffer,
  useVideos,
} from "../../features/portal/hooks";
import { addDays, startOfDay } from "../../features/portal/periods";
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
  { value: "PENDING", label: "En attente" },
  { value: "PROCESSING", label: "En cours" },
  { value: "COMPLETED", label: "Terminée" },
  { value: "COMPLETED_WITH_WARNINGS", label: "Terminée avec avertissement" },
  { value: "FAILED", label: "Échec" },
  { value: "CANCELLED", label: "Annulée" },
];

function isActive(video: VideoRequest): boolean {
  return video.status === "PENDING" || video.status === "PROCESSING";
}

function isReady(video: VideoRequest): boolean {
  return video.status === "COMPLETED" || video.status === "COMPLETED_WITH_WARNINGS";
}

function regenerateActionLabel(video: VideoRequest): string {
  return video.status === "FAILED" ? "Réessayer" : "Régénérer";
}

function regenerateUrl(video: VideoRequest): string {
  const params = new URLSearchParams({
    camera: video.cameraId,
    from: video.from,
    to: video.to,
    cadence: `${video.cadence}`,
    regenerate: "1",
  });
  return `/videos/nouvelle?${params.toString()}`;
}

/** Tri de la file de génération (PH-14) ; « createdAt » est l'ordre par défaut (plus récentes). */
type VideoSortField = "createdAt" | "name" | "period" | "cadence" | "status" | "size";

function videoSortValue(video: VideoRequest, field: VideoSortField): string | number | null {
  switch (field) {
    case "createdAt":
      return video.createdAt;
    case "name":
      return video.name;
    case "period":
      return video.from;
    case "cadence":
      return video.cadence;
    case "status":
      return videoStatusLabel(video.status);
    case "size":
      return video.sizeBytes;
  }
}

function formatPeriod(video: VideoRequest): string {
  const from = new Date(video.from);
  const to = new Date(video.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "-";

  const sameDay = from.toDateString() === to.toDateString();
  if (sameDay) {
    return `${formatDate(video.from)} · ${formatTimeShort(video.from)} – ${formatTimeShort(
      video.to,
    )}`;
  }
  return `${formatDate(video.from)} → ${formatDate(video.to)}`;
}

function progressLabel(video: VideoRequest): string | null {
  if (video.status === "PROCESSING") return `En cours · ${video.progressPercent} %`;
  if (video.status === "PENDING") return "En attente de démarrage";
  return null;
}

export function VideosPage() {
  const videos = useVideos();
  const offer = useOffer();
  const deleteVideoMutation = useDeleteVideo();
  const [statusFilter, setStatusFilter] = useState<VideoFilter>("all");
  const [cameraFilter, setCameraFilter] = useState("all");
  const [sort, setSort] = useState<SortState<VideoSortField>>({ sort: "createdAt", order: "desc" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Version à jour de la vidéo ouverte : le détail suit le rafraîchissement automatique.
  const selectedVideo = useMemo(
    () =>
      selectedId ? ((videos.data ?? []).find((video) => video.id === selectedId) ?? null) : null,
    [selectedId, videos.data],
  );
  const setSelectedVideo = (video: VideoRequest | null) => setSelectedId(video?.id ?? null);
  const [videoToDelete, setVideoToDelete] = useState<VideoRequest | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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
    const filtered = (videos.data ?? []).filter((video) => {
      const statusMatches = statusFilter === "all" || video.status === statusFilter;
      const cameraMatches = cameraFilter === "all" || video.cameraId === cameraFilter;
      return statusMatches && cameraMatches;
    });
    return sortRows(filtered, sort, videoSortValue);
  }, [cameraFilter, statusFilter, videos.data, sort]);

  if (videos.isPending || offer.isPending) {
    return <LoadingState label="Chargement de vos vidéos…" />;
  }

  if (videos.isError || isOfferLoadFailure(offer) || !videos.data) {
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
  // Sans abonnement, l'API n'impose pas de plafond (limites nulles).
  const maxVideos = offer.data?.maxVideos ?? null;
  const maxConcurrent = offer.data?.concurrentGenerations ?? null;
  const retentionDays = retentionDaysOf(offer.data);
  const retentionStart = startOfDay(addDays(new Date(), -retentionDays));

  const canRegenerate = (video: VideoRequest): boolean =>
    !isActive(video) && new Date(video.from).getTime() >= retentionStart.getTime();

  const handleDownload = async (video: VideoRequest) => {
    setActionMessage(null);
    setActionError(null);
    try {
      await downloadVideo(video);
      setActionMessage(`Le téléchargement de « ${video.name} » a été préparé.`);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Le téléchargement n'a pas pu être préparé. Réessayez dans un instant.",
      );
    }
  };

  const handleDelete = async () => {
    const target = videoToDelete;
    if (!target) return;
    setDeleteError(null);
    setActionMessage(null);
    setActionError(null);
    try {
      await deleteVideoMutation.mutateAsync(target.id);
      setVideoToDelete(null);
      setSelectedId((current) => (current === target.id ? null : current));
      setActionMessage("La vidéo a été supprimée. Les images originales sont conservées.");
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "La vidéo n'a pas pu être supprimée. Réessayez dans un instant.",
      );
    }
  };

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

      {actionMessage ? (
        <Alert color="green" variant="light" withCloseButton onClose={() => setActionMessage(null)}>
          {actionMessage}
        </Alert>
      ) : null}

      {actionError ? (
        <Alert color="red" variant="light" withCloseButton onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      ) : null}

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
          <Table.ScrollContainer minWidth={1120}>
            <Table verticalSpacing="sm" highlightOnHover>
              <Table.Thead>
                <Table.Tr>
                  <SortableTh field="name" sort={sort} onSort={setSort}>
                    Vidéo
                  </SortableTh>
                  <SortableTh field="period" sort={sort} onSort={setSort} firstOrder="desc">
                    Période
                  </SortableTh>
                  <SortableTh field="cadence" sort={sort} onSort={setSort}>
                    Cadence
                  </SortableTh>
                  <SortableTh field="status" sort={sort} onSort={setSort}>
                    État
                  </SortableTh>
                  <SortableTh field="size" sort={sort} onSort={setSort} firstOrder="desc">
                    Durée · Taille
                  </SortableTh>
                  <Table.Th>Actions</Table.Th>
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
                                color={video.status === "PROCESSING" ? "blue" : "gray"}
                              />
                              <Text size="xs" c="dimmed">
                                {progress}
                              </Text>
                            </Stack>
                          ) : null}
                          {video.warning ? (
                            <Group gap={4} align="flex-start" wrap="nowrap">
                              <IconAlert size={14} />
                              <Text size="xs" c={video.status === "FAILED" ? "red" : "orange"}>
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
                            : "-"}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        {active ? (
                          <Text size="xs" c="dimmed">
                            -
                          </Text>
                        ) : (
                          <Group gap={4} wrap="nowrap">
                            {isReady(video) ? (
                              <>
                                <ActionIcon
                                  variant="light"
                                  aria-label={`Lire ${video.name}`}
                                  title="Lire la vidéo"
                                  onClick={() => setSelectedVideo(video)}
                                >
                                  <IconPlay size={16} />
                                </ActionIcon>
                                <ActionIcon
                                  variant="light"
                                  aria-label={`Télécharger ${video.name}`}
                                  title="Télécharger"
                                  onClick={() => void handleDownload(video)}
                                >
                                  <IconDownload size={16} />
                                </ActionIcon>
                              </>
                            ) : null}
                            {canRegenerate(video) ? (
                              <ActionIcon
                                component={Link}
                                to={regenerateUrl(video)}
                                variant="light"
                                aria-label={`${regenerateActionLabel(video)} ${video.name}`}
                                title={regenerateActionLabel(video)}
                              >
                                <IconRefresh size={16} />
                              </ActionIcon>
                            ) : null}
                            <ActionIcon
                              color="red"
                              variant="light"
                              aria-label={`Supprimer ${video.name}`}
                              title="Supprimer"
                              onClick={() => {
                                setDeleteError(null);
                                setVideoToDelete(video);
                              }}
                            >
                              <IconTrash size={16} />
                            </ActionIcon>
                          </Group>
                        )}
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

      <Modal
        opened={Boolean(selectedVideo)}
        onClose={() => setSelectedVideo(null)}
        title={selectedVideo?.name}
        size="xl"
        centered
      >
        {selectedVideo ? (
          <Stack gap="md">
            {selectedVideo.videoUrl ? (
              <video
                controls
                src={selectedVideo.videoUrl}
                style={{ width: "100%", borderRadius: 8, background: "#000" }}
              />
            ) : (
              <Paper withBorder radius="md" p="xl" bg="dark.9">
                <Stack align="center" gap="xs">
                  <Box c="white">
                    <IconVideo size={48} />
                  </Box>
                  <Text fw={600} c="white">
                    Lecture de démonstration
                  </Text>
                  <Text size="sm" c="gray.4" ta="center">
                    Le fichier vidéo sera lisible ici dès que le service de génération aura fourni
                    le média final.
                  </Text>
                </Stack>
              </Paper>
            )}

            {selectedVideo.warning ? (
              <Alert color="orange" variant="light" icon={<IconAlert size={18} />}>
                {selectedVideo.warning}
              </Alert>
            ) : null}

            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
              <Box>
                <Text size="xs" c="dimmed">
                  Caméra
                </Text>
                <Text size="sm" fw={600}>
                  {selectedVideo.cameraName}
                </Text>
              </Box>
              <Box>
                <Text size="xs" c="dimmed">
                  Période
                </Text>
                <Text size="sm" fw={600}>
                  {formatPeriod(selectedVideo)}
                </Text>
              </Box>
              <Box>
                <Text size="xs" c="dimmed">
                  Cadence
                </Text>
                <Text size="sm" fw={600}>
                  {selectedVideo.cadence} i/s
                </Text>
              </Box>
              <Box>
                <Text size="xs" c="dimmed">
                  Durée · Taille
                </Text>
                <Text size="sm" fw={600}>
                  {selectedVideo.sizeBytes !== null
                    ? `${formatDuration(selectedVideo.durationSeconds)} · ${formatBytes(
                        selectedVideo.sizeBytes,
                      )}`
                    : "-"}
                </Text>
              </Box>
            </SimpleGrid>

            <Group justify="flex-end" gap="sm">
              <Button variant="default" onClick={() => setSelectedVideo(null)}>
                Fermer
              </Button>
              {isReady(selectedVideo) ? (
                <Button
                  leftSection={<IconDownload size={16} />}
                  onClick={() => {
                    setSelectedVideo(null);
                    void handleDownload(selectedVideo);
                  }}
                >
                  Télécharger la vidéo
                </Button>
              ) : null}
            </Group>
          </Stack>
        ) : null}
      </Modal>

      <Modal
        opened={Boolean(videoToDelete)}
        onClose={() => {
          setVideoToDelete(null);
          setDeleteError(null);
        }}
        title="Supprimer cette vidéo ?"
        centered
      >
        {videoToDelete ? (
          <Stack gap="md">
            <Text>
              La vidéo « {videoToDelete.name} » sera retirée de votre bibliothèque. Les images
              originales ne sont pas supprimées.
            </Text>
            {deleteError ? (
              <Alert color="red" variant="light">
                {deleteError}
              </Alert>
            ) : null}
            <Group justify="flex-end" gap="sm">
              <Button
                variant="default"
                onClick={() => {
                  setVideoToDelete(null);
                  setDeleteError(null);
                }}
              >
                Annuler
              </Button>
              <Button
                color="red"
                loading={deleteVideoMutation.isPending}
                onClick={() => void handleDelete()}
              >
                Supprimer
              </Button>
            </Group>
          </Stack>
        ) : null}
      </Modal>
    </Stack>
  );
}

import {
  Alert,
  Anchor,
  Box,
  Button,
  Card,
  Grid,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { Link, useNavigate } from "react-router-dom";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconAlert, IconVideo } from "../../components/icons";
import { CameraPreview } from "../../features/portal/components/CameraPreview";
import { GalleryImageCard } from "../../features/portal/components/GalleryImageCard";
import { NoOfferCard } from "../../features/portal/components/NoOfferCard";
import { OfferSummaryCard } from "../../features/portal/components/OfferSummaryCard";
import { StatCard } from "../../features/portal/components/StatCard";
import { CameraStatusBadge } from "../../features/portal/components/StatusBadge";
import {
  useCameras,
  isNoOfferError,
  useClientProfile,
  useImages,
  useOffer,
  useSummary,
} from "../../features/portal/hooks";
import {
  formatBytes,
  formatElapsed,
  formatNumber,
  formatPercentDelta,
  formatRelativeTime,
} from "../../lib/format";

export function DashboardPage() {
  const { data: profile } = useClientProfile();
  const navigate = useNavigate();
  const summary = useSummary();
  const cameras = useCameras();
  const offer = useOffer();
  const latestImages = useImages({ pageSize: 4 });

  if (summary.isPending) {
    return <LoadingState label="Chargement de votre tableau de bord…" />;
  }

  if (summary.isError || !summary.data) {
    return (
      <ErrorState
        message="Impossible de charger votre tableau de bord."
        onRetry={() => summary.refetch()}
      />
    );
  }

  const data = summary.data;
  const firstName = profile?.displayName.split(/\s+/)[0];
  const delta = formatPercentDelta(data.imagesToday, data.imagesYesterday);
  const offlineCamera = cameras.data?.find((camera) => camera.status === "offline");
  const retentionDays = offer.data
    ? offer.data.retentionStandardDays + offer.data.retentionExtraDays
    : null;
  const subtitle = `${profile?.clientName ?? "Votre espace"}${
    offer.data && retentionDays
      ? ` · offre ${offer.data.name} · images conservées ${retentionDays} jours`
      : ""
  }`;

  return (
    <Stack gap="lg">
      <PageHeader
        title={firstName ? `Bonjour ${firstName}` : "Bonjour"}
        subtitle={subtitle}
        action={
          <Button component={Link} to="/videos/nouvelle" leftSection={<IconVideo size={16} />}>
            Créer un timelapse
          </Button>
        }
      />

      {offlineCamera ? (
        <Alert
          color="orange"
          variant="light"
          icon={<IconAlert size={18} />}
          title={`${offlineCamera.name} ne transmet plus${
            offlineCamera.lastImageAt ? ` depuis ${formatElapsed(offlineCamera.lastImageAt)}` : ""
          }`}
        >
          Vérifiez l'alimentation et la connexion réseau de la caméra. Vous serez prévenu dès son
          retour.
        </Alert>
      ) : null}

      <SimpleGrid cols={{ base: 1, sm: 2, xl: 4 }} spacing="md">
        <StatCard
          label="Caméras actives"
          value={`${data.camerasActive}/${data.camerasTotal}`}
          hint={`${data.camerasOffline} hors ligne · ${data.camerasPending} en attente`}
        />
        <StatCard
          label="Images aujourd'hui"
          value={formatNumber(data.imagesToday)}
          hint={delta ? `${delta} par rapport à hier` : undefined}
        />
        <StatCard
          label="Stockage utilisé"
          value={formatBytes(data.storageUsedBytes)}
          hint={
            offer.data ? `${offer.data.storageLabel} avec l'offre ${offer.data.name}` : undefined
          }
        />
        <StatCard
          label="Vidéos timelapse"
          value={formatNumber(data.videosTotal)}
          hint={`${data.videosInProgress} génération${data.videosInProgress > 1 ? "s" : ""} en cours · ${data.requestsInProgress} demande${data.requestsInProgress > 1 ? "s" : ""} d'archive en cours`}
        />
      </SimpleGrid>

      <Grid gap="md">
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Card withBorder radius="md" p={0}>
            <Group justify="space-between" p="lg">
              <Title order={3} fz="lg">
                Mes caméras
              </Title>
              <Anchor component={Link} to="/cameras" size="sm">
                Tout voir
              </Anchor>
            </Group>

            {cameras.isPending ? <LoadingState label="Chargement des caméras…" /> : null}
            {cameras.data && cameras.data.length === 0 ? (
              <Text size="sm" c="dimmed" px="lg" pb="lg">
                Aucune caméra n'est encore rattachée à votre espace.
              </Text>
            ) : null}
            {cameras.isError ? (
              <ErrorState
                message="Impossible de charger vos caméras."
                onRetry={() => cameras.refetch()}
              />
            ) : null}

            {cameras.data && cameras.data.length > 0 ? (
              <Table.ScrollContainer minWidth={560} visibleFrom="sm">
                <Table verticalSpacing="sm" horizontalSpacing="lg" highlightOnHover>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Caméra</Table.Th>
                      <Table.Th>État</Table.Th>
                      <Table.Th>Dernière image</Table.Th>
                      <Table.Th />
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {cameras.data.map((camera) => (
                      <Table.Tr key={camera.id}>
                        <Table.Td>
                          <Group gap="sm" wrap="nowrap">
                            <Box w={56} style={{ flexShrink: 0 }}>
                              <CameraPreview camera={camera} height={34} showTimestamp={false} />
                            </Box>
                            <div>
                              <Text size="sm" fw={600}>
                                {camera.name}
                              </Text>
                              <Text size="xs" c="dimmed">
                                {camera.location}
                              </Text>
                            </div>
                          </Group>
                        </Table.Td>
                        <Table.Td>
                          <CameraStatusBadge status={camera.status} />
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm" c="dimmed">
                            {camera.lastImageAt ? formatRelativeTime(camera.lastImageAt) : "jamais"}
                          </Text>
                        </Table.Td>
                        <Table.Td ta="right">
                          <Button
                            component={Link}
                            to={`/galerie?camera=${camera.id}`}
                            variant="default"
                            size="xs"
                          >
                            Voir les images
                          </Button>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            ) : null}

            {/* Mobile : une carte par caméra (maquette « Tableau de bord — mobile »). */}
            {cameras.data && cameras.data.length > 0 ? (
              <Stack gap="sm" px="md" pb="md" hiddenFrom="sm">
                {cameras.data.map((camera) => (
                  <UnstyledButton
                    key={camera.id}
                    component={Link}
                    to={`/galerie?camera=${camera.id}`}
                    aria-label={`Voir les images de ${camera.name}`}
                  >
                    <Paper withBorder radius="md" p="sm">
                      <Group gap="sm" wrap="nowrap">
                        <Box w={72} style={{ flexShrink: 0 }}>
                          <CameraPreview camera={camera} height={48} showTimestamp={false} />
                        </Box>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <Text size="sm" fw={600}>
                            {camera.name}
                          </Text>
                          <Text size="xs" c="dimmed">
                            {camera.lastImageAt ? formatRelativeTime(camera.lastImageAt) : "jamais"}
                          </Text>
                        </div>
                        <CameraStatusBadge status={camera.status} />
                      </Group>
                    </Paper>
                  </UnstyledButton>
                ))}
              </Stack>
            ) : null}
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Stack gap="md">
            {offer.data ? <OfferSummaryCard offer={offer.data} /> : null}
            {offer.isPending ? <LoadingState label="Chargement de votre offre…" /> : null}
            {offer.isError && isNoOfferError(offer.error) ? <NoOfferCard /> : null}
            {offer.isError && !isNoOfferError(offer.error) ? (
              <ErrorState
                message="Impossible de charger votre offre."
                onRetry={() => offer.refetch()}
              />
            ) : null}

            <Paper withBorder radius="md" p="lg">
              <Group justify="space-between" mb="sm">
                <Text fw={700}>Dernières images</Text>
                <Anchor component={Link} to="/galerie" size="sm">
                  Galerie
                </Anchor>
              </Group>

              {latestImages.isPending ? <LoadingState label="Chargement des images…" /> : null}
              {latestImages.isError ? (
                <Text size="sm" c="red">
                  Impossible de charger les dernières images.
                </Text>
              ) : null}
              {latestImages.data && latestImages.data.items.length === 0 ? (
                <Text size="sm" c="dimmed">
                  Aucune image récente.
                </Text>
              ) : null}

              <SimpleGrid cols={2} spacing="xs">
                {latestImages.data?.items.map((image) => (
                  <GalleryImageCard
                    key={image.id}
                    image={image}
                    compact
                    onOpen={(selected) => navigate(`/galerie?camera=${selected.cameraId}`)}
                  />
                ))}
              </SimpleGrid>
            </Paper>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}

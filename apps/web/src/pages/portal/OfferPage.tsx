import {
  Alert,
  Button,
  Card,
  Grid,
  Group,
  List,
  Paper,
  SimpleGrid,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconCheck } from "../../components/icons";
import { OfferStatusBadge } from "../../features/portal/components/StatusBadge";
import { OfferSummaryCard } from "../../features/portal/components/OfferSummaryCard";
import { useOffer } from "../../features/portal/hooks";
import { formatDate, formatFrequencyLabel } from "../../lib/format";

function Feature({ label, value }: { label: string; value: string }) {
  return (
    <Paper withBorder radius="md" p="md">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={700} mt={2}>
        {value}
      </Text>
    </Paper>
  );
}

export function OfferPage() {
  const offer = useOffer();

  if (offer.isPending) {
    return <LoadingState label="Chargement de votre offre…" />;
  }

  if (offer.isError || !offer.data) {
    return (
      <ErrorState
        message="Impossible de charger votre offre."
        onRetry={() => offer.refetch()}
      />
    );
  }

  const data = offer.data;
  const remainingDays = Math.ceil(
    (new Date(data.renewalAt).getTime() - Date.now()) / 86_400_000,
  );

  return (
    <Stack gap="lg">
      <PageHeader
        title="Mon offre"
        subtitle="Votre abonnement Camera FTP et les limites associées."
        action={<OfferStatusBadge status={data.status} />}
      />

      <Alert color="blue" variant="light">
        Formule souscrite le {formatDate(data.startedAt)}. Renouvellement le{" "}
        {formatDate(data.renewalAt)}
        {remainingDays > 0 ? ` (dans ${remainingDays} jours)` : ""}.
      </Alert>

      <Grid gap="md">
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Card withBorder radius="md" p="lg">
            <Group justify="space-between" mb="md">
              <div>
                <Text size="xs" fw={700} c="dimmed" tt="uppercase">
                  Formule actuelle
                </Text>
                <Title order={2}>{data.name}</Title>
              </div>
              <OfferStatusBadge status={data.status} />
            </Group>
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
              <Feature
                label="Caméras autorisées"
                value={data.maxCameras === null ? "Illimité" : `${data.maxCameras}`}
              />
              <Feature
                label="Fréquence maximale"
                value={formatFrequencyLabel(data.maxFrequencySeconds)}
              />
              <Feature label="Résolution maximale" value={data.maxResolution} />
              <Feature
                label="Conservation des images"
                value={`${data.retentionStandardDays} jours + ${data.retentionExtraDays} jours`}
              />
              <Feature label="Stockage" value={data.storageLabel} />
              <Feature
                label="Vidéos timelapse"
                value={data.maxVideos === null ? "Illimité" : `${data.maxVideos}`}
              />
              <Feature
                label="Générations simultanées"
                value={
                  data.concurrentGenerations === null
                    ? "Illimité"
                    : `${data.concurrentGenerations}`
                }
              />
              <Feature label="Assistance" value={data.supportLabel} />
            </SimpleGrid>
          </Card>

          <Card withBorder radius="md" p="lg" mt="md">
            <Title order={3} mb="sm">
              Ce que comprend votre offre
            </Title>
            <List
              spacing="xs"
              icon={
                <ThemeIcon color="green" variant="light" size={20} radius="xl">
                  <IconCheck size={12} />
                </ThemeIcon>
              }
            >
              <List.Item>
                Conservation de {data.retentionStandardDays} jours incluse, extensible à{" "}
                {data.retentionExtraDays} jours.
              </List.Item>
              <List.Item>
                Images jusqu'à {data.maxResolution}, à la fréquence de{" "}
                {formatFrequencyLabel(data.maxFrequencySeconds)}.
              </List.Item>
              <List.Item>
                {data.maxVideos === null
                  ? "Génération de vidéos timelapse sans limite."
                  : `Jusqu'à ${data.maxVideos} vidéos timelapse.`}
              </List.Item>
              <List.Item>
                {data.concurrentGenerations === null
                  ? "Générations simultanées illimitées."
                  : `${data.concurrentGenerations} générations simultanées.`}
              </List.Item>
              <List.Item>Assistance : {data.supportLabel.toLowerCase()}.</List.Item>
            </List>
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Stack gap="md">
            <OfferSummaryCard offer={data} />
            <Card withBorder radius="md" p="lg">
              <Text fw={700}>Une question sur votre offre ?</Text>
              <Text size="sm" c="dimmed" mt={4}>
                Notre équipe vous accompagne pour ajuster le nombre de caméras ou la durée
                de conservation.
              </Text>
              <Button
                variant="light"
                fullWidth
                mt="md"
                component="a"
                href="mailto:support@homnet.cm"
              >
                Contacter le support
              </Button>
            </Card>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}

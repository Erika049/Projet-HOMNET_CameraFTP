import {
  Alert,
  Button,
  Card,
  Grid,
  Group,
  Progress,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconCheckCircle, IconInfo } from "../../components/ui-icons";
import { NoOfferCard } from "../../features/portal/components/NoOfferCard";
import { OfferStatusBadge } from "../../features/portal/components/StatusBadge";
import {
  isNoOfferError,
  useClientProfile,
  useOffer,
  useSummary,
} from "../../features/portal/hooks";
import type { ClientSummary, Offer } from "../../features/portal/types";
import { formatBytes, formatDate, formatFrequencyLabel } from "../../lib/format";

const SUBTITLE = "Votre abonnement, son utilisation et les options disponibles";

export function OfferPage() {
  const offer = useOffer();
  const summary = useSummary();
  const { data: profile } = useClientProfile();

  if (offer.isPending) {
    return <LoadingState label="Chargement de votre offre…" />;
  }

  if (offer.isError && isNoOfferError(offer.error)) {
    return (
      <Stack gap="lg">
        <PageHeader title="Mon offre" subtitle={SUBTITLE} />
        <NoOfferCard title="Aucune offre active" />
      </Stack>
    );
  }

  if (offer.isError || !offer.data) {
    return (
      <ErrorState message="Impossible de charger votre offre." onRetry={() => offer.refetch()} />
    );
  }

  const data = offer.data;
  const supportEmail = profile?.support?.email ?? null;

  return (
    <Stack gap="lg">
      <PageHeader title="Mon offre" subtitle={SUBTITLE} />

      <Grid gap="md">
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Stack gap="md">
            <CurrentOfferCard offer={data} />
            {summary.data ? <UsageCard offer={data} summary={summary.data} /> : null}
            {summary.isPending ? <LoadingState label="Chargement de votre utilisation…" /> : null}
            {summary.isError ? (
              <ErrorState
                message="Impossible de charger votre utilisation."
                onRetry={() => summary.refetch()}
              />
            ) : null}
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Stack gap="md">
            <Card withBorder radius="md" p="lg">
              <Text fw={700}>Changer d'offre</Text>
              <Text size="sm" c="dimmed" mt={4}>
                Le changement d'offre est étudié par HOMNET, qui vous recontacte pour confirmer le
                changement et sa date d'effet.
              </Text>
              {supportEmail ? (
                <Button
                  fullWidth
                  mt="md"
                  component="a"
                  href={`mailto:${supportEmail}?subject=${encodeURIComponent(
                    `Changement d'offre (${data.name})`,
                  )}`}
                >
                  Contacter le support
                </Button>
              ) : null}
            </Card>

            <Alert color="blue" variant="light" icon={<IconInfo size={18} />} title="Résiliation">
              En cas de résiliation, vos images restent accessibles jusqu'à la fin de la période
              payée, puis un export peut être demandé.
            </Alert>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}

function limit(value: number | null): string {
  return value === null ? "illimité" : `${value}`;
}

function CurrentOfferCard({ offer }: { offer: Offer }) {
  const features = [
    offer.maxCameras === null ? "Caméras illimitées" : `Jusqu'à ${offer.maxCameras} caméras`,
    `${formatFrequencyLabel(offer.maxFrequencySeconds)} maximum · ${offer.maxResolution}`,
    `Conservation ${offer.retentionStandardDays} jours + ${offer.retentionExtraDays} jours prolongés`,
    `Stockage ${offer.storageLabel.toLowerCase()}`,
    `${limit(offer.concurrentGenerations)} générations de timelapse simultanées`,
    `Assistance : ${offer.supportLabel.toLowerCase()}`,
  ];

  return (
    <Card
      radius="md"
      p="lg"
      style={{ border: "2px solid var(--mantine-color-homnet-6)" }}
      aria-label="Offre actuelle"
    >
      <Group justify="space-between" align="flex-start">
        <div>
          <Text size="xs" fw={600} c="homnet.6" tt="uppercase" style={{ letterSpacing: "0.5px" }}>
            Offre actuelle
          </Text>
          <Title order={2} mt={4}>
            {offer.name}
          </Title>
          <Text size="sm" c="dimmed" mt={4}>
            Active depuis le {formatDate(offer.startedAt)} · renouvellement le{" "}
            {formatDate(offer.renewalAt)}
          </Text>
        </div>
        <OfferStatusBadge status={offer.status} />
      </Group>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" verticalSpacing="sm" mt="lg">
        {features.map((feature) => (
          <Group key={feature} gap="sm" wrap="nowrap" align="flex-start">
            <Text c="green.7" style={{ display: "flex" }}>
              <IconCheckCircle size={20} />
            </Text>
            <Text size="sm">{feature}</Text>
          </Group>
        ))}
      </SimpleGrid>
    </Card>
  );
}

interface MeterProps {
  label: string;
  used: number;
  max: number | null;
  value: string;
  hint: string;
}

function Meter({ label, used, max, value, hint }: MeterProps) {
  const percent = max !== null && max > 0 ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div>
      <Group justify="space-between" mb={6}>
        <Text size="sm">{label}</Text>
        <Text size="sm" fw={700}>
          {value}
        </Text>
      </Group>
      {/* Pas de jauge sans plafond (offre illimitée) : elle n'aurait pas de sens. */}
      {max !== null ? <Progress value={percent} size="sm" radius="xl" aria-label={label} /> : null}
      <Text size="xs" c="dimmed" mt={6}>
        {hint}
      </Text>
    </div>
  );
}

function UsageCard({ offer, summary }: { offer: Offer; summary: ClientSummary }) {
  const camerasLeft =
    offer.maxCameras === null ? null : Math.max(0, offer.maxCameras - summary.camerasTotal);

  return (
    <Card withBorder radius="md" p="lg">
      <Title order={3} fz="lg" mb="md">
        Utilisation actuelle
      </Title>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="xl" verticalSpacing="lg">
        <Meter
          label="Caméras"
          used={summary.camerasTotal}
          max={offer.maxCameras}
          value={`${summary.camerasTotal} / ${limit(offer.maxCameras)}`}
          hint={
            camerasLeft === null
              ? "Nombre de caméras illimité"
              : `${camerasLeft} caméra${camerasLeft > 1 ? "s" : ""} encore disponible${
                  camerasLeft > 1 ? "s" : ""
                }`
          }
        />
        <Meter
          label="Vidéos conservées"
          used={summary.videosTotal}
          max={offer.maxVideos}
          value={`${summary.videosTotal} / ${limit(offer.maxVideos)}`}
          hint="Les plus anciennes peuvent être supprimées"
        />
        <Meter
          label="Générations en cours"
          used={summary.videosInProgress}
          max={offer.concurrentGenerations}
          value={`${summary.videosInProgress} / ${limit(offer.concurrentGenerations)}`}
          hint="Générations de timelapse simultanées"
        />
        <Meter
          label="Demandes d'export ce mois"
          used={offer.exportsThisMonth}
          max={offer.maxExportsPerMonth}
          value={`${offer.exportsThisMonth} / ${limit(offer.maxExportsPerMonth)}`}
          hint={
            offer.maxExportsPerMonth === null
              ? "Nombre de demandes illimité"
              : "Les demandes refusées ne sont pas comptées"
          }
        />
        <Meter
          label="Stockage"
          used={0}
          max={null}
          value={formatBytes(summary.storageUsedBytes)}
          hint={`${offer.storageLabel} avec l'offre ${offer.name}`}
        />
      </SimpleGrid>
    </Card>
  );
}

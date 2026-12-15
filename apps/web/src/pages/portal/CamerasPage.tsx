import {
  Alert,
  Button,
  Center,
  Group,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconAlert, IconSearch, IconVideo } from "../../components/icons";
import { IconInfo, IconMessage } from "../../components/ui-icons";
import { CameraCard } from "../../features/portal/components/CameraCard";
import { useCameras, useClientProfile, useOffer } from "../../features/portal/hooks";
import type { CameraStatus } from "../../features/portal/types";
import { formatElapsed } from "../../lib/format";

type CameraFilter = "all" | Extract<CameraStatus, "active" | "offline" | "pending">;

function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? "s" : ""}`;
}

export function CamerasPage() {
  const cameras = useCameras();
  const offer = useOffer();
  const { data: profile } = useClientProfile();
  const [searchParams] = useSearchParams();
  const [filter, setFilter] = useState<CameraFilter>("all");
  // La recherche de l'en-tête arrive par ?q= ; le champ de la page reste modifiable ensuite.
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");

  if (cameras.isPending) {
    return <LoadingState label="Chargement de vos caméras…" />;
  }

  if (cameras.isError) {
    return (
      <ErrorState message="Impossible de charger vos caméras." onRetry={() => cameras.refetch()} />
    );
  }

  const items = cameras.data;
  const counts = {
    all: items.length,
    active: items.filter((camera) => camera.status === "active").length,
    offline: items.filter((camera) => camera.status === "offline").length,
    pending: items.filter((camera) => camera.status === "pending").length,
  };

  const query = search.trim().toLowerCase();
  const visible = items.filter((camera) => {
    const matchesFilter = filter === "all" || camera.status === filter;
    const matchesSearch =
      query.length === 0 || `${camera.name} ${camera.location}`.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });

  const maxCameras = offer.data?.maxCameras ?? null;
  const subtitle =
    offer.data && maxCameras !== null
      ? `${plural(items.length, "caméra")} sur ${maxCameras} autorisées par l'offre ${offer.data.name}`
      : plural(items.length, "caméra");
  const offline = items.filter((camera) => camera.status === "offline");
  const supportEmail = profile?.support?.email ?? null;

  return (
    <Stack gap="lg">
      <PageHeader
        title="Mes caméras"
        subtitle={subtitle}
        action={
          <Button component={Link} to="/videos/nouvelle" leftSection={<IconVideo size={16} />}>
            Générer un timelapse
          </Button>
        }
      />

      <Group gap="md" wrap="wrap">
        <TextInput
          placeholder="Rechercher une caméra"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setSearch(value);
          }}
          w={{ base: "100%", sm: 320 }}
          aria-label="Rechercher une caméra"
        />
        <SegmentedControl
          value={filter}
          onChange={(value) => setFilter(value as CameraFilter)}
          color="homnet"
          data={[
            { label: `Toutes (${counts.all})`, value: "all" },
            { label: `Actives (${counts.active})`, value: "active" },
            { label: `Hors ligne (${counts.offline})`, value: "offline" },
            { label: `En attente (${counts.pending})`, value: "pending" },
          ]}
        />
      </Group>

      {offline.map((camera) => (
        <Alert
          key={camera.id}
          color="orange"
          variant="light"
          icon={<IconAlert size={18} />}
          title={`${camera.name} ne transmet plus${
            camera.lastImageAt ? ` depuis ${formatElapsed(camera.lastImageAt)}` : ""
          }`}
        >
          Vérifiez l'alimentation et la connexion réseau. Si le problème persiste, contactez le
          support HOMNET.
        </Alert>
      ))}

      {visible.length === 0 ? (
        <Center py="xl">
          <Text c="dimmed">
            {items.length === 0
              ? "Aucune caméra n'est encore rattachée à votre espace."
              : "Aucune caméra ne correspond à votre recherche."}
          </Text>
        </Center>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3, xl: 4 }} spacing="md">
          {visible.map((camera) => (
            <CameraCard key={camera.id} camera={camera} />
          ))}
        </SimpleGrid>
      )}

      <Paper withBorder radius="md" p="lg">
        <Group justify="space-between" gap="md" wrap="wrap">
          <Group gap="md" wrap="nowrap" align="flex-start" style={{ flex: 1, minWidth: 240 }}>
            <Text c="homnet.6" mt={2} style={{ display: "flex" }}>
              <IconInfo size={22} />
            </Text>
            <div>
              <Text fw={600}>Ajouter une caméra</Text>
              <Text size="sm" c="dimmed">
                L'installation et la configuration des caméras sont réalisées par HOMNET. Contactez
                le support pour en ajouter une.
              </Text>
            </div>
          </Group>
          {supportEmail ? (
            <Button
              component="a"
              href={`mailto:${supportEmail}?subject=${encodeURIComponent("Ajout d'une caméra")}`}
              variant="default"
              leftSection={<IconMessage size={16} />}
            >
              Contacter le support
            </Button>
          ) : null}
        </Group>
      </Paper>
    </Stack>
  );
}

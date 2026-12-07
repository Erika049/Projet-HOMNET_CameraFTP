import {
  Alert,
  Button,
  Center,
  Group,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import { Link } from "react-router-dom";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconSearch, IconVideo } from "../../components/icons";
import { CameraCard } from "../../features/portal/components/CameraCard";
import { useCameras } from "../../features/portal/hooks";
import type { CameraStatus } from "../../features/portal/types";

type CameraFilter = "all" | Extract<CameraStatus, "active" | "offline" | "pending">;

export function CamerasPage() {
  const cameras = useCameras();
  const [filter, setFilter] = useState<CameraFilter>("all");
  const [search, setSearch] = useState("");

  if (cameras.isPending) {
    return <LoadingState label="Chargement de vos caméras…" />;
  }

  if (cameras.isError) {
    return (
      <ErrorState
        message="Impossible de charger vos caméras."
        onRetry={() => cameras.refetch()}
      />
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
      query.length === 0 ||
      `${camera.name} ${camera.location}`.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });

  return (
    <Stack gap="lg">
      <PageHeader
        title="Mes caméras"
        subtitle="Suivez l'état de vos caméras et accédez à leurs images."
        action={
          <Button
            component={Link}
            to="/videos/nouvelle"
            leftSection={<IconVideo size={16} />}
          >
            Générer un timelapse
          </Button>
        }
      />

      <Group justify="space-between" gap="md" wrap="wrap">
        <SegmentedControl
          value={filter}
          onChange={(value) => setFilter(value as CameraFilter)}
          data={[
            { label: `Toutes (${counts.all})`, value: "all" },
            { label: `Actives (${counts.active})`, value: "active" },
            { label: `Hors ligne (${counts.offline})`, value: "offline" },
            { label: `En attente (${counts.pending})`, value: "pending" },
          ]}
        />
        <TextInput
          placeholder="Rechercher une caméra…"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          w={{ base: "100%", sm: 280 }}
          aria-label="Rechercher une caméra"
        />
      </Group>

      {visible.length === 0 ? (
        <Center py="xl">
          <Text c="dimmed">Aucune caméra ne correspond à votre recherche.</Text>
        </Center>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, xl: 3 }} spacing="md">
          {visible.map((camera) => (
            <CameraCard key={camera.id} camera={camera} />
          ))}
        </SimpleGrid>
      )}

      <Alert color="blue" variant="light" title="Besoin d'une nouvelle caméra ?">
        Contactez votre commercial HOMNET pour ajouter un site ou une caméra à votre
        offre.
      </Alert>
    </Stack>
  );
}

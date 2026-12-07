import {
  Button,
  Card,
  Group,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { Link, useLocation } from "react-router-dom";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconClock } from "../../components/icons";

const CONTENT: Record<string, { title: string; subtitle: string }> = {
  "/videos": {
    title: "Vidéos timelapse",
    subtitle: "Vos vidéos générées et leur statut de traitement.",
  },
  "/videos/nouvelle": {
    title: "Nouvelle vidéo timelapse",
    subtitle: "Choisissez une caméra, une période et une cadence.",
  },
  "/exports": {
    title: "Mes exports",
    subtitle: "Vos archives téléchargées et les protections associées.",
  },
};

const FALLBACK = {
  title: "Bientôt disponible",
  subtitle: "Cette fonctionnalité arrive prochainement dans votre portail.",
};

export function ComingSoonPage() {
  const { pathname } = useLocation();
  const content = CONTENT[pathname] ?? FALLBACK;

  return (
    <Stack gap="lg">
      <PageHeader title={content.title} subtitle={content.subtitle} />

      <Card withBorder radius="md" p="xl" maw={640}>
        <Stack align="center" gap="md">
          <ThemeIcon size={56} radius="xl" variant="light" color="blue">
            <IconClock size={28} />
          </ThemeIcon>
          <Title order={3} ta="center">
            En cours de développement
          </Title>
          <Text c="dimmed" ta="center">
            Cet écran fait partie des prochaines étapes du portail client. Le socle, la
            liste des caméras et le détail de votre offre sont déjà disponibles.
          </Text>
          <Group>
            <Button component={Link} to="/">
              Retour au tableau de bord
            </Button>
            <Button variant="light" component={Link} to="/cameras">
              Voir mes caméras
            </Button>
          </Group>
        </Stack>
      </Card>
    </Stack>
  );
}

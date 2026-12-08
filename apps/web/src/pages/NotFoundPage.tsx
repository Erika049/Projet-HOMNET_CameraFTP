import { Button, Stack, Text, Title } from "@mantine/core";
import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <Stack gap="md" align="center" py="xl">
      <Text fw={800} c="blue.6" style={{ fontSize: 64, lineHeight: 1 }}>
        404
      </Text>
      <Title order={2}>Page introuvable</Title>
      <Text c="dimmed" ta="center" maw={480}>
        La page demandée n'existe pas ou a été déplacée. Revenez au tableau de bord pour retrouver
        vos caméras.
      </Text>
      <Button component={Link} to="/" mt="sm">
        Retour au tableau de bord
      </Button>
    </Stack>
  );
}

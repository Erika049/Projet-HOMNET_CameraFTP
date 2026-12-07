import { Group, Loader } from "@mantine/core";

export function LoadingState({ label = "Chargement en cours" }: { label?: string }) {
  return (
    <Group justify="center" py="xl">
      <Loader size="md" aria-label={label} />
    </Group>
  );
}

import { Group, Stack, Text } from "@mantine/core";

/** Monogramme « H » de HOMNET, dessiné en SVG pour rester net à toutes les tailles. */
export function HomnetMark({
  size = 28,
  color = "var(--mantine-color-homnet-6)",
}: {
  size?: number;
  color?: string;
}) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <g fill={color}>
        <path d="M20 20 33 31v48L20 68Z" />
        <path d="M43.5 6 56.5 17v35l-13-11Z" />
        <path d="M43.5 48 56.5 59v35l-13-11Z" />
        <path d="M67 20 80 31v48L67 68Z" />
      </g>
    </svg>
  );
}

/** Logo « Camera FTP par HOMNET » des maquettes. `inverted` pour un fond bleu. */
export function Brand({ inverted = false }: { inverted?: boolean }) {
  const main = inverted ? "white" : "var(--mantine-color-dark-8)";
  const sub = inverted ? "rgba(255,255,255,0.85)" : "var(--mantine-color-homnet-6)";
  return (
    <Group gap={8} wrap="nowrap">
      <HomnetMark size={30} color={inverted ? "white" : undefined} />
      <Stack gap={0}>
        <Text fw={700} size="md" c={main} lh={1.1}>
          Camera FTP
        </Text>
        <Text fw={600} size="xs" c={sub} lh={1.1}>
          par HOMNET
        </Text>
      </Stack>
    </Group>
  );
}

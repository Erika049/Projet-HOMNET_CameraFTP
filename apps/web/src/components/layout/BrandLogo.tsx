import { Group, Text } from "@mantine/core";
import { HomnetEmblem } from "../Brand";

/** Logo de la barre latérale du portail client (fond clair). */
export function BrandLogo() {
  return (
    <Group gap={10} wrap="nowrap">
      <HomnetEmblem size={36} />
      <div>
        <Text fw={800} size="sm" style={{ lineHeight: 1.1 }}>
          Camera FTP
        </Text>
        <Text size="xs" fw={600} c="blue.7" style={{ lineHeight: 1.1, letterSpacing: 0.2 }}>
          par HOMNET
        </Text>
      </div>
    </Group>
  );
}

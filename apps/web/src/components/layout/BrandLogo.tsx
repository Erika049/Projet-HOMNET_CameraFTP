import { Box, Group, Text } from "@mantine/core";

export function BrandLogo() {
  return (
    <Group gap="xs" wrap="nowrap">
      <Box
        style={{
          width: 40,
          height: 40,
          borderRadius: 8,
          overflow: "hidden",
          background: "white",
          border: "1px solid var(--mantine-color-gray-2)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <img
          src="/logo-homnet.jpeg"
          alt="HOMNET"
          style={{ width: "90%", height: "90%", objectFit: "contain" }}
        />
      </Box>
      <div>
        <Text fw={800} size="sm" style={{ lineHeight: 1.1 }}>
          Camera FTP
        </Text>
        <Text size="xs" c="dimmed" style={{ lineHeight: 1.1 }}>
          par HOMNET
        </Text>
      </div>
    </Group>
  );
}

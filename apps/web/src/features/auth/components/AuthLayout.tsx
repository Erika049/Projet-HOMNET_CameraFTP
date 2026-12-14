import { Box, Group, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";
import { IconCamera, IconShield, IconVideo } from "../../../components/icons";
import { HomnetEmblem, HomnetLogoCard } from "../../../components/Brand";

function Bullet({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <Group gap="sm" wrap="nowrap">
      <Box c="white" style={{ display: "flex", flexShrink: 0 }}>
        {icon}
      </Box>
      <Text c="white" size="sm" fw={500}>
        {text}
      </Text>
    </Group>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <Box style={{ minHeight: "100vh", display: "flex", background: "white" }}>
      <Box
        visibleFrom="md"
        style={{
          flex: "1 1 55%",
          background: "linear-gradient(150deg, #1f6bff 0%, #0b49cc 100%)",
          color: "white",
          padding: "40px 52px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          gap: 48,
          minHeight: "100vh",
        }}
      >
        <HomnetLogoCard width={170} />

        <Stack gap="lg" maw={560}>
          <Title order={1} c="white" style={{ fontSize: 42, lineHeight: 1.15 }}>
            Vos caméras, vos images, vos timelapses.
          </Title>
          <Text c="blue.1" size="lg">
            Suivez l'avancement de vos chantiers et la sécurité de vos sites depuis un seul espace.
          </Text>
          <Stack gap="sm" mt="sm">
            <Bullet
              icon={<IconCamera size={20} />}
              text="Toutes vos caméras réunies au même endroit"
            />
            <Bullet icon={<IconVideo size={20} />} text="Timelapses générés en quelques clics" />
            <Bullet
              icon={<IconShield size={20} />}
              text="Images protégées et conservées selon votre offre"
            />
          </Stack>
        </Stack>

        <Text size="xs" c="blue.1">
          © 2026 HOMNET · Douala, Cameroun
        </Text>
      </Box>

      <Box
        style={{
          flex: "1 1 45%",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
          background: "white",
        }}
      >
        <Box w="100%" maw={430}>
          <Group gap="sm" mb="xl" hiddenFrom="md">
            <HomnetEmblem size={40} />
            <div>
              <Text fw={800} size="sm" style={{ lineHeight: 1.1 }}>
                Camera FTP
              </Text>
              <Text size="xs" c="dimmed" style={{ lineHeight: 1.1 }}>
                par HOMNET
              </Text>
            </div>
          </Group>
          {children}
        </Box>
      </Box>
    </Box>
  );
}

import { Box, Group, Stack, Text, Title } from "@mantine/core";
import type { ReactNode } from "react";
import { Brand, HomnetLogoCard } from "./Brand";
import { IconPlay, IconShield, IconVideo } from "./ui-icons";
import classes from "./AuthLayout.module.css";

const FEATURES = [
  { icon: IconVideo, label: "Toutes vos caméras réunies au même endroit" },
  { icon: IconPlay, label: "Timelapses générés en quelques clics" },
  { icon: IconShield, label: "Images protégées et conservées selon votre offre" },
];

/**
 * Mise en page des écrans d'authentification, communs à tous les profils : panneau HOMNET à
 * gauche (logo officiel en carte blanche), formulaire à droite.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className={classes.root}>
      <aside className={classes.panel}>
        <HomnetLogoCard width={170} />
        <Stack gap="md" className={classes.pitch}>
          <Title order={1} c="white" className={classes.headline}>
            Vos caméras, vos images, vos timelapses.
          </Title>
          <Text c="rgba(255,255,255,0.9)" size="md" maw={420}>
            Suivez l'avancement de vos chantiers et la sécurité de vos sites depuis un seul espace.
          </Text>
          <Stack gap={10} mt="sm">
            {FEATURES.map(({ icon: Icon, label }) => (
              <Group key={label} gap={10} wrap="nowrap">
                <Icon size={18} color="white" />
                <Text size="sm" c="white">
                  {label}
                </Text>
              </Group>
            ))}
          </Stack>
          <Text size="xs" c="rgba(255,255,255,0.75)" mt="xl">
            © {new Date().getFullYear()} HOMNET · Douala, Cameroun
          </Text>
        </Stack>
      </aside>
      <main className={classes.content}>
        <Box className={classes.mobileBrand}>
          <Brand />
        </Box>
        <Box className={classes.form}>{children}</Box>
      </main>
    </div>
  );
}

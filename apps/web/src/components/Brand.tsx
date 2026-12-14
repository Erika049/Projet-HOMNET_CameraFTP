import { Box, Group, Paper, Stack, Text } from "@mantine/core";

/** Logo officiel complet (emblème, « HOMNET » et signature). */
export const HOMNET_LOGO_SRC = "/logo-homnet.png";
/** Emblème seul (cercle et « H »), extrait du logo officiel pour les petits formats. */
export const HOMNET_MARK_SRC = "/logo-homnet-mark.png";

/**
 * Emblème HOMNET pour les petites tailles (barres latérales, en-têtes, mobile).
 * Sur fond bleu (`onDark`), un liseré blanc et une ombre le détachent du fond.
 */
export function HomnetEmblem({ size = 36, onDark = false }: { size?: number; onDark?: boolean }) {
  return (
    <Box
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: "50%",
        ...(onDark
          ? {
              background: "white",
              padding: 3,
              boxShadow: "0 4px 14px rgba(4, 34, 102, 0.35)",
            }
          : {}),
      }}
    >
      <img
        src={HOMNET_MARK_SRC}
        alt="HOMNET"
        style={{ display: "block", width: "100%", height: "100%", objectFit: "contain" }}
      />
    </Box>
  );
}

/**
 * Logo officiel complet, en carte blanche, pour les grands espaces (panneau de connexion).
 * La carte garde le logo bleu lisible sur les fonds bleus.
 */
export function HomnetLogoCard({ width = 170 }: { width?: number }) {
  return (
    <Paper
      bg="white"
      radius="lg"
      p={14}
      w={width}
      style={{
        boxShadow: "0 12px 32px rgba(4, 34, 102, 0.28)",
        border: "1px solid rgba(255, 255, 255, 0.6)",
      }}
    >
      <img
        src={HOMNET_LOGO_SRC}
        alt="HOMNET – Live in Another Way"
        style={{ display: "block", width: "100%", height: "auto" }}
      />
    </Paper>
  );
}

/** Logo « Camera FTP par HOMNET » des maquettes. `inverted` pour un fond bleu. */
export function Brand({ inverted = false }: { inverted?: boolean }) {
  const main = inverted ? "white" : "var(--mantine-color-dark-8)";
  const sub = inverted ? "rgba(255,255,255,0.85)" : "var(--mantine-color-homnet-6)";
  return (
    <Group gap={10} wrap="nowrap">
      <HomnetEmblem size={inverted ? 42 : 36} onDark={inverted} />
      <Stack gap={0}>
        <Text fw={700} size="md" c={main} lh={1.1}>
          Camera FTP
        </Text>
        <Text fw={600} size="xs" c={sub} lh={1.1} style={{ letterSpacing: 0.2 }}>
          par HOMNET
        </Text>
      </Stack>
    </Group>
  );
}

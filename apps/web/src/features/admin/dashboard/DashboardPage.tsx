import { Button, Card, Group, Paper, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { consoleApi } from "../../../lib/api/console";
import { formatBytes, formatDate, formatElapsed, formatNumber } from "../../../lib/format";
import { IconPlus, IconVideo } from "../../../components/ui-icons";
import { can, useSession } from "../../../lib/session";
import type { Permission } from "@camera-ftp/shared";
import { CHARTE_TABLE_STYLES } from "../../../components/table-styles";

const MAX_BAR = 3_000_000;

function KpiCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card withBorder radius="lg" padding="lg">
      <Stack gap={4}>
        <Text size="xs" fw={600} tt="uppercase" c="dimmed" style={{ letterSpacing: "0.05em" }}>
          {label}
        </Text>
        <Text fw={700} fz={28} lh={1.2}>
          {value}
        </Text>
        {hint ? (
          <Text size="xs" c="dimmed">
            {hint}
          </Text>
        ) : null}
      </Stack>
    </Card>
  );
}

/** Tableau de bord admin (maquette « Vue d'ensemble »). */
export function DashboardPage() {
  const { data: user } = useSession();
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "dashboard"],
    queryFn: consoleApi.dashboard,
    refetchInterval: 60_000,
  });

  const today = new Date().toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const toProcess = data?.toProcess;
  // Chaque ligne mène à l'écran qui la traite, si le profil peut l'ouvrir (sinon simple texte).
  const processRows: {
    label: string;
    count: number;
    urgent?: boolean;
    to: string;
    permission?: Permission;
  }[] = [
    {
      label: "Demandes d'export en attente",
      count: toProcess?.pendingExports ?? 0,
      to: "/admin/demandes",
      permission: "exports.validate",
    },
    {
      label: "Protections des preuves à valider",
      count: toProcess?.evidenceToValidate ?? 0,
      to: "/admin/demandes",
      permission: "exports.validate",
    },
    {
      label: "Dossiers en fin de conservation (7 j)",
      count: toProcess?.foldersEndingRetention ?? 0,
      to: "/admin/archivage",
      permission: "archives.manage",
    },
    {
      label: "Abonnements expirant sous 15 j",
      count: toProcess?.expiringSubscriptions ?? 0,
      to: "/admin/offres",
      permission: "settings.manage",
    },
    {
      label: "Générations vidéo en échec (24 h)",
      count: toProcess?.failedVideoJobs24h ?? 0,
      urgent: (toProcess?.failedVideoJobs24h ?? 0) > 0,
      to: "/admin/supervision",
    },
  ];

  const maxDay = Math.max(...(data?.imagesPerDay.map((d) => d.count) ?? [0]), 1);
  const offerTotal = Math.max(...(data?.offers.map((o) => o.clients) ?? [0]), 1);

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={1} fz={24} fw={700} c="#1E293B">
            Vue d'ensemble
          </Title>
          <Text size="sm" c="dimmed">
            Activité de la plateforme · {today}
          </Text>
        </div>
        <Group gap="sm">
          {can(user, "clients.create") && (
            <Button
              component={Link}
              to="/admin/clients?nouveau=1"
              variant="default"
              leftSection={<IconPlus size={16} />}
            >
              Nouveau client
            </Button>
          )}
          {can(user, "cameras.manage") && (
            <Button
              component={Link}
              to="/admin/cameras?nouveau=1"
              leftSection={<IconVideo size={16} />}
            >
              Nouvelle caméra
            </Button>
          )}
        </Group>
      </Group>

      <SimpleGrid cols={{ base: 1, xs: 2, xl: 4 }}>
        <KpiCard
          label="Clients actifs"
          value={isLoading ? "…" : `${data?.clients.active ?? 0}`}
          hint={`${data?.clients.total ?? 0} clients au total`}
        />
        <KpiCard
          label="Caméras"
          value={isLoading ? "…" : `${data?.cameras.total ?? 0}`}
          hint={`${data?.cameras.active ?? 0} actives · ${data?.cameras.offline ?? 0} hors ligne · ${data?.cameras.pending ?? 0} en attente`}
        />
        <KpiCard
          label="Images reçues (24 h)"
          value={isLoading ? "…" : formatNumber(data?.images24h ?? 0)}
          hint="reçues et acceptées"
        />
        <KpiCard
          label="Stockage total"
          value={isLoading ? "…" : formatBytes(data?.storageBytes ?? 0)}
          hint="images conservées"
        />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, lg: 3 }} spacing="lg">
        <Card withBorder radius="lg" padding="lg">
          <Group justify="space-between" mb="md">
            <Text fw={600}>Images reçues par jour</Text>
            <Text size="xs" c="dimmed">
              en millions
            </Text>
          </Group>
          <Stack gap="sm">
            {(data?.imagesPerDay ?? []).map((d) => {
              const millions = d.count / 1_000_000;
              const width = Math.max(2, Math.round((d.count / maxDay) * 100));
              return (
                <Group key={d.date} gap="sm" wrap="nowrap">
                  <Text size="sm" fw={600} w={36} ta="right">
                    {millions >= 0.1 ? millions.toFixed(1).replace(".", ",") : "0"}
                  </Text>
                  <div style={{ flex: 1, background: "#F1F5F9", borderRadius: 6, height: 14 }}>
                    <div
                      style={{
                        width: `${Math.min(100, width)}%`,
                        height: "100%",
                        borderRadius: 6,
                        background:
                          d.date === data?.imagesPerDay.at(-1)?.date ? "#2563EB" : "#93C5FD",
                      }}
                    />
                  </div>
                  <Text size="xs" c="dimmed" w={40}>
                    {d.date.slice(8, 10)}/{d.date.slice(5, 7)}
                  </Text>
                </Group>
              );
            })}
          </Stack>
        </Card>

        <Card withBorder radius="lg" padding="lg">
          <Group justify="space-between" mb="md">
            <Text fw={600}>À traiter</Text>
            {can(user, "exports.validate") && (
              <Button component={Link} to="/admin/demandes" variant="subtle" size="compact-sm">
                Demandes
              </Button>
            )}
          </Group>
          <Stack gap="sm">
            {processRows.map((row) => (
              <Group key={row.label} justify="space-between" wrap="nowrap">
                {!row.permission || can(user, row.permission) ? (
                  <Text
                    component={Link}
                    to={row.to}
                    size="sm"
                    c={row.urgent ? "red" : undefined}
                    style={{ textDecoration: "none" }}
                  >
                    {row.label}
                  </Text>
                ) : (
                  <Text size="sm" c={row.urgent ? "red" : undefined}>
                    {row.label}
                  </Text>
                )}
                <Text
                  size="sm"
                  fw={700}
                  c={row.count > 0 ? (row.urgent ? "red" : "blue") : "dimmed"}
                >
                  • {formatNumber(row.count)}
                </Text>
              </Group>
            ))}
          </Stack>
        </Card>

        <Card withBorder radius="lg" padding="lg">
          <Text fw={600} mb="md">
            Répartition par offre
          </Text>
          <Stack gap="md">
            {(data?.offers ?? []).map((o) => {
              const pct = Math.round((o.clients / offerTotal) * 100);
              const color =
                o.planCode === "PREMIUM"
                  ? "#0F172A"
                  : o.planCode === "ENTERPRISE"
                    ? "#94A3B8"
                    : "#2563EB";
              return (
                <div key={o.planCode}>
                  <Group justify="space-between" mb={4}>
                    <Text size="sm" fw={500}>
                      {o.planName}
                    </Text>
                    <Text size="sm" fw={700}>
                      {o.clients}
                    </Text>
                  </Group>
                  <div style={{ background: "#F1F5F9", borderRadius: 4, height: 8 }}>
                    <div
                      style={{
                        width: `${Math.max(4, pct)}%`,
                        height: "100%",
                        borderRadius: 4,
                        background: color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
            {data && data.offers.length === 0 && (
              <Text size="sm" c="dimmed">
                Aucune offre configurée.
              </Text>
            )}
          </Stack>
        </Card>
      </SimpleGrid>

      <Paper withBorder radius="lg">
        <Group
          justify="space-between"
          px="md"
          py="sm"
          style={{ borderBottom: "1px solid #E2E8F0" }}
        >
          <Text fw={600}>Caméras hors ligne</Text>
          <Button component={Link} to="/admin/supervision" variant="subtle" size="compact-sm">
            Supervision
          </Button>
        </Group>
        <Table.ScrollContainer minWidth={640}>
          <Table styles={CHARTE_TABLE_STYLES}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Caméra</Table.Th>
                <Table.Th>Client</Table.Th>
                <Table.Th>Dernière image</Table.Th>
                <Table.Th>Fréquence</Table.Th>
                <Table.Th>Depuis</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {(data?.offlineCameras ?? []).map((c) => (
                <Table.Tr key={c.id}>
                  <Table.Td fw={500}>{c.name}</Table.Td>
                  <Table.Td>{c.clientName ?? "-"}</Table.Td>
                  <Table.Td>{c.lastImageAt ? formatDate(c.lastImageAt) : "jamais"}</Table.Td>
                  <Table.Td>
                    {c.captureIntervalSeconds === 1 ? "1 / s" : `1 / ${c.captureIntervalSeconds} s`}
                  </Table.Td>
                  <Table.Td>
                    <Text component="span" size="sm" fw={600} c="red">
                      • {formatElapsed(c.offlineSince ?? c.lastImageAt ?? new Date().toISOString())}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
              {data && data.offlineCameras.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Text size="sm" c="dimmed" ta="center" py="md">
                      Aucune caméra hors ligne.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Paper>
    </Stack>
  );
}

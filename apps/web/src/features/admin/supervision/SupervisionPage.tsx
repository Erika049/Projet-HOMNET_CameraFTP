import { Badge, Card, Group, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import type { SupervisionResponse } from "@camera-ftp/shared";
import { useQuery } from "@tanstack/react-query";
import { consoleApi } from "../../../lib/api/console";
import { formatBytes, formatDateTime, formatElapsed } from "../../../lib/format";
import { InterruptionHistory } from "./InterruptionHistory";
import { CHARTE_TABLE_STYLES } from "../../../components/table-styles";

const SERVICE_STATUS: Record<string, { label: string; color: string }> = {
  OK: { label: "Opérationnel", color: "green" },
  DEGRADED: { label: "Dégradé", color: "yellow" },
  DOWN: { label: "Hors service", color: "red" },
};

const REASON_LABELS: Record<string, string> = {
  FORMAT: "Format invalide",
  SIZE: "Taille excessive",
  TIMESTAMP: "Horodatage",
  DUPLICATE: "Doublon",
  UNKNOWN: "Autre",
};

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card withBorder radius="lg" padding="md">
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {label}
      </Text>
      <Text fz={22} fw={700}>
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </Card>
  );
}

/** Page Supervision : santé des services, flux d'images, file vidéo, stockage, incidents. */
export function SupervisionPage() {
  const { data, isLoading } = useQuery<SupervisionResponse>({
    queryKey: ["admin", "supervision"],
    queryFn: consoleApi.supervision,
    refetchInterval: 30_000,
  });

  if (isLoading || !data) {
    return (
      <Text size="sm" c="dimmed">
        Chargement de la supervision…
      </Text>
    );
  }

  return (
    <Stack gap="lg">
      <div>
        <Title order={1} fz={24} fw={700} c="#1E293B">
          Supervision
        </Title>
        <Text size="sm" c="dimmed">
          État des services et du pipeline - actualisé toutes les 30 s (généré le{" "}
          {formatDateTime(data.generatedAt)}).
        </Text>
      </div>

      <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
        <Stat
          label="Images / s"
          value={data.imagesPerSecond.value.toFixed(1)}
          hint={`moy. ${data.imagesPerSecond.averageSeconds.toFixed(1)} s entre images`}
        />
        <Stat
          label="Rejetées (24 h)"
          value={`${data.rejected24h.count} (${(data.rejected24h.ratio * 100).toFixed(1)} %)`}
        />
        <Stat
          label="File vidéo"
          value={`${data.videoQueue.pending + data.videoQueue.processing}`}
          hint={`${data.videoQueue.pending} en attente · ${data.videoQueue.processing} en cours · ${data.videoQueue.failed24h} échecs 24 h`}
        />
        <Stat
          label="Stockage"
          value={
            data.storage.quotaBytes
              ? `${formatBytes(data.storage.usedBytes)} / ${formatBytes(data.storage.quotaBytes)}`
              : formatBytes(data.storage.usedBytes)
          }
          hint={
            data.storage.percent !== null
              ? `${data.storage.percent.toFixed(1)} % utilisé`
              : "illimité"
          }
        />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
        <Card withBorder radius="lg" padding="md">
          <Text fw={700} mb="sm">
            Services
          </Text>
          <Stack gap="xs">
            {data.services.map((s) => {
              const meta = SERVICE_STATUS[s.status] ?? { label: "Hors service", color: "red" };
              return (
                <Group key={s.name} justify="space-between" wrap="nowrap">
                  <div>
                    <Text size="sm" fw={600}>
                      {s.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {s.detail}
                    </Text>
                  </div>
                  <Badge variant="light" color={meta.color} radius="xl" tt="none" fw={600}>
                    {meta.label}
                  </Badge>
                </Group>
              );
            })}
          </Stack>
        </Card>

        <Card withBorder radius="lg" padding="md">
          <Text fw={700} mb="sm">
            Rejets par motif (24 h)
          </Text>
          {data.rejectedByReason.length === 0 ? (
            <Text size="sm" c="dimmed">
              Aucun rejet sur les dernières 24 h.
            </Text>
          ) : (
            <Stack gap="xs">
              {data.rejectedByReason.map((r) => (
                <Group key={r.reason} justify="space-between">
                  <Text size="sm">{REASON_LABELS[r.reason] ?? r.reason}</Text>
                  <Text size="sm" fw={600}>
                    {r.count}
                  </Text>
                </Group>
              ))}
            </Stack>
          )}
        </Card>
      </SimpleGrid>

      {data.incidents.length > 0 && (
        <Card
          withBorder
          radius="lg"
          padding="md"
          style={{ borderColor: "#FECACA", background: "#FEF2F2" }}
        >
          <Text fw={700} c="#991B1B" mb="sm">
            Incidents en cours
          </Text>
          <Stack gap="xs">
            {data.incidents.map((i, idx) => (
              <Group key={idx} justify="space-between">
                <Text size="sm" c="#7F1D1D">
                  {i.label}
                  {i.clientName ? ` - ${i.clientName}` : ""}
                </Text>
                <Text size="xs" c="#7F1D1D">
                  depuis {i.since ? formatElapsed(i.since) : "-"}
                </Text>
              </Group>
            ))}
          </Stack>
        </Card>
      )}

      <Card withBorder radius="lg" padding="md">
        <Text fw={700} mb="sm">
          Caméras hors ligne ({data.offlineCameras.length})
        </Text>
        {data.offlineCameras.length === 0 ? (
          <Text size="sm" c="dimmed">
            Toutes les caméras envoient des images.
          </Text>
        ) : (
          <Table verticalSpacing="sm" styles={CHARTE_TABLE_STYLES}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Caméra</Table.Th>
                <Table.Th>Client</Table.Th>
                <Table.Th>Dernière image</Table.Th>
                <Table.Th>Hors ligne depuis</Table.Th>
                <Table.Th>Intervalle</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.offlineCameras.map((c) => (
                <Table.Tr key={c.id}>
                  <Table.Td fw={600}>{c.name}</Table.Td>
                  <Table.Td>{c.clientName ?? "-"}</Table.Td>
                  <Table.Td>{c.lastImageAt ? formatDateTime(c.lastImageAt) : "Jamais"}</Table.Td>
                  <Table.Td>
                    <Badge variant="light" color="red" radius="xl" tt="none" fw={600}>
                      {c.offlineSince ? formatElapsed(c.offlineSince) : "-"}
                    </Badge>
                  </Table.Td>
                  <Table.Td>1 image / {c.captureIntervalSeconds} s</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Card>

      <InterruptionHistory />
    </Stack>
  );
}

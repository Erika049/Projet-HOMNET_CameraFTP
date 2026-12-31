import { Card, Group, Pagination, SegmentedControl, Select, Table, Text } from "@mantine/core";
import {
  INCIDENT_CATEGORIES,
  INCIDENT_CATEGORY_LABELS,
  type IncidentCategory,
  type InterruptionPeriod,
  type SortState,
} from "@camera-ftp/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { SortableTh } from "../../../components/SortableTh";
import { StatusPill, type StatusPillTone } from "../../../components/StatusPill";
import { consoleApi } from "../../../lib/api/console";
import { formatShortDateTime } from "../../../lib/format";

const LIMIT = 10;

const PERIODS: { value: InterruptionPeriod; label: string }[] = [
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 jours" },
  { value: "30d", label: "30 jours" },
  { value: "90d", label: "90 jours" },
];

const TONES: Record<IncidentCategory, StatusPillTone> = {
  RECEPTION: "warning",
  VIDEO: "danger",
  EXPORT: "danger",
  ARCHIVE: "warning",
  NOTIFICATION: "masked",
};

/**
 * Journal des incidents (ADM-04, cahier des charges §11.5) : fichiers refusés, générations de
 * vidéo en échec, exports non aboutis, anomalies d'archivage et notifications non envoyées,
 * avec le diagnostic de chaque incident.
 */
export function IncidentJournal() {
  const [period, setPeriod] = useState<InterruptionPeriod>("7d");
  const [category, setCategory] = useState<IncidentCategory | null>(null);
  const [page, setPage] = useState(1);
  // Seule la date est triable : le journal fusionne plusieurs sources par ordre chronologique.
  const [sort, setSort] = useState<SortState<"occurredAt">>({ sort: "occurredAt", order: "desc" });
  const onSort = (next: SortState<"occurredAt">) => {
    setSort(next);
    setPage(1);
  };

  const journal = useQuery({
    queryKey: ["admin", "supervision", "incidents", period, category, page, sort.order],
    queryFn: () =>
      consoleApi.incidents({
        period,
        category: category ?? undefined,
        page,
        limit: LIMIT,
        order: sort.order,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
  const data = journal.data;

  const options = INCIDENT_CATEGORIES.map((c) => ({
    value: c,
    label: data
      ? `${INCIDENT_CATEGORY_LABELS[c]} (${data.counts[c]})`
      : INCIDENT_CATEGORY_LABELS[c],
  }));

  return (
    <Card withBorder radius="lg" padding={0}>
      <Group justify="space-between" align="flex-end" p="md" gap="md">
        <div>
          <Text fw={700}>Journal des incidents</Text>
          <Text size="xs" c="dimmed">
            Fichiers refusés, échecs de génération, exports non aboutis, anomalies d&apos;archivage
            et notifications non envoyées, du plus récent au plus ancien.
          </Text>
        </div>
        <Group gap="sm" align="flex-end">
          <Select
            w={280}
            aria-label="Filtrer par type d'incident"
            placeholder="Tous les incidents"
            data={options}
            value={category}
            clearable
            onChange={(value) => {
              setCategory(value as IncidentCategory | null);
              setPage(1);
            }}
          />
          <SegmentedControl
            size="sm"
            aria-label="Période des incidents"
            value={period}
            onChange={(value) => {
              setPeriod(value as InterruptionPeriod);
              setPage(1);
            }}
            data={PERIODS}
          />
        </Group>
      </Group>

      {journal.isError ? (
        <Text size="sm" c="red" px="md" pb="md">
          Le journal des incidents n&apos;a pas pu être chargé. Réessayez dans un instant.
        </Text>
      ) : (
        <Table.ScrollContainer minWidth={840}>
          <Table verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <SortableTh field="occurredAt" sort={sort} onSort={onSort} firstOrder="desc">
                  Date
                </SortableTh>
                <Table.Th>Type</Table.Th>
                <Table.Th>Élément</Table.Th>
                <Table.Th>Client / caméra</Table.Th>
                <Table.Th>Diagnostic</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data?.items.map((item) => (
                <Table.Tr key={item.id}>
                  <Table.Td>
                    <Text size="sm">{formatShortDateTime(item.occurredAt)}</Text>
                  </Table.Td>
                  <Table.Td>
                    <StatusPill tone={TONES[item.category]}>
                      {INCIDENT_CATEGORY_LABELS[item.category]}
                    </StatusPill>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" fw={600} style={{ wordBreak: "break-all" }}>
                      {item.title}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{item.clientName ?? "-"}</Text>
                    {item.cameraName && (
                      <Text size="xs" c="dimmed">
                        {item.cameraName}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <Text size="xs" c="#64748B" style={{ wordBreak: "break-word" }}>
                      {item.detail}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
              {data && data.items.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      Aucun incident sur cette période.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
              {!data && journal.isLoading && (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      Chargement…
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}

      {data && data.total > 0 && (
        <Group
          justify="space-between"
          px="md"
          py="sm"
          style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}
        >
          <Text size="xs" c="dimmed">
            {`${(data.page - 1) * LIMIT + 1} – ${Math.min(data.total, data.page * LIMIT)} sur ${data.total.toLocaleString("fr-FR")} incidents`}
          </Text>
          {data.total > LIMIT && (
            <Pagination
              total={Math.ceil(data.total / LIMIT)}
              value={page}
              onChange={setPage}
              size="sm"
            />
          )}
        </Group>
      )}
    </Card>
  );
}

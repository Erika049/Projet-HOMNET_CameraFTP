import { Card, Group, Pagination, SegmentedControl, Select, Table, Text } from "@mantine/core";
import {
  type CameraInterruption,
  captureRateLabel,
  type InterruptionPeriod,
  type InterruptionSortField,
  type SortState,
} from "@camera-ftp/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { SortableTh } from "../../../components/SortableTh";
import { StatusPill } from "../../../components/StatusPill";
import { consoleApi } from "../../../lib/api/console";
import { formatElapsed, formatShortDateTime } from "../../../lib/format";

const LIMIT = 10;

const PERIODS: { value: InterruptionPeriod; label: string }[] = [
  { value: "24h", label: "24 h" },
  { value: "7d", label: "7 jours" },
  { value: "30d", label: "30 jours" },
  { value: "90d", label: "90 jours" },
];

/** Durée d'une interruption : jusqu'à sa fin, ou jusqu'à maintenant si elle est en cours. */
export function interruptionDuration(item: CameraInterruption, now: Date = new Date()): string {
  if (item.endedAt) return formatElapsed(item.startedAt, new Date(item.endedAt));
  return item.ongoing ? formatElapsed(item.startedAt, now) : "-";
}

/** Images manquées estimées (CAM-12) : « ≈ 120 », « - » si la fin n'est pas enregistrée. */
export function missedImagesLabel(item: CameraInterruption): string {
  return item.estimatedMissedImages === null
    ? "-"
    : `≈ ${item.estimatedMissedImages.toLocaleString("fr-FR")}`;
}

/**
 * Historique des interruptions des caméras (CAM-08, cahier des charges §11.4) : périodes sans
 * image, de la plus récente à la plus ancienne, filtrables par caméra et par période, avec le
 * nombre d'images non reçues estimé d'après la fréquence de la caméra (CAM-12, §15.4).
 */
export function InterruptionHistory() {
  const [period, setPeriod] = useState<InterruptionPeriod>("7d");
  const [cameraId, setCameraId] = useState<string | null>(null);
  const [cameraLabel, setCameraLabel] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState<InterruptionSortField>>({
    sort: "startedAt",
    order: "desc",
  });
  const onSort = (next: SortState<InterruptionSortField>) => {
    setSort(next);
    setPage(1);
  };

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const history = useQuery({
    queryKey: ["admin", "supervision", "interruptions", period, cameraId, page, sort],
    queryFn: () =>
      consoleApi.interruptions({
        period,
        cameraId: cameraId ?? undefined,
        page,
        limit: LIMIT,
        sort: sort.sort,
        order: sort.order,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  // Recherche côté serveur : toutes les caméras sont accessibles, quel que soit leur nombre.
  const cameras = useQuery({
    queryKey: ["admin", "cameras", "interruption-filter", debounced],
    queryFn: () => consoleApi.cameras({ page: 1, limit: 20, search: debounced || undefined }),
    staleTime: 60_000,
  });

  const cameraOptions = useMemo(() => {
    const options = (cameras.data?.items ?? []).map((c) => ({
      value: c.id,
      label: c.clientName ? `${c.name} · ${c.clientName}` : c.name,
    }));
    // La caméra choisie reste affichée même si elle sort des résultats de la recherche.
    if (cameraId && cameraLabel && !options.some((o) => o.value === cameraId)) {
      options.unshift({ value: cameraId, label: cameraLabel });
    }
    return options;
  }, [cameras.data, cameraId, cameraLabel]);

  const data = history.data;

  return (
    <Card withBorder radius="lg" padding={0}>
      <Group justify="space-between" align="flex-end" p="md" gap="md">
        <div>
          <Text fw={700}>Historique des interruptions</Text>
          <Text size="xs" c="dimmed">
            Périodes sans image reçue dans le délai attendu, de la dernière image à la reprise. Les
            images manquées sont estimées d'après la fréquence de chaque caméra.
          </Text>
        </div>
        <Group gap="sm" align="flex-end">
          <Select
            w={260}
            aria-label="Filtrer par caméra"
            placeholder="Toutes les caméras"
            data={cameraOptions}
            value={cameraId}
            searchable
            clearable
            searchValue={search}
            onSearchChange={setSearch}
            filter={({ options }) => options}
            nothingFoundMessage={cameras.isFetching ? "Recherche…" : "Aucune caméra"}
            onChange={(value, option) => {
              setCameraId(value);
              setCameraLabel(option?.label ?? null);
              setPage(1);
            }}
          />
          <SegmentedControl
            size="sm"
            aria-label="Période"
            value={period}
            onChange={(value) => {
              setPeriod(value as InterruptionPeriod);
              setPage(1);
            }}
            data={PERIODS}
          />
        </Group>
      </Group>

      {history.isError ? (
        <Text size="sm" c="red" px="md" pb="md">
          L'historique des interruptions n'a pas pu être chargé. Réessayez dans un instant.
        </Text>
      ) : (
        <Table.ScrollContainer minWidth={840}>
          <Table verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <SortableTh field="camera" sort={sort} onSort={onSort}>
                  Caméra
                </SortableTh>
                <SortableTh field="startedAt" sort={sort} onSort={onSort} firstOrder="desc">
                  Début
                </SortableTh>
                <SortableTh field="endedAt" sort={sort} onSort={onSort} firstOrder="desc">
                  Fin
                </SortableTh>
                <SortableTh field="duration" sort={sort} onSort={onSort} firstOrder="desc">
                  Durée
                </SortableTh>
                <SortableTh field="missedImages" sort={sort} onSort={onSort} firstOrder="desc">
                  Images manquées
                </SortableTh>
                <SortableTh field="status" sort={sort} onSort={onSort}>
                  État
                </SortableTh>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data?.items.map((item) => (
                <Table.Tr key={item.id}>
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {item.cameraName}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {item.clientName ?? "Sans client"}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{formatShortDateTime(item.startedAt)}</Text>
                    <Text size="xs" c="dimmed">
                      dernière image
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">
                      {item.endedAt
                        ? formatShortDateTime(item.endedAt)
                        : item.ongoing
                          ? "-"
                          : "Non enregistrée"}
                    </Text>
                    {item.endReason && (
                      <Text size="xs" c="dimmed">
                        {item.endReason}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{interruptionDuration(item)}</Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm">{missedImagesLabel(item)}</Text>
                    <Text size="xs" c="dimmed">
                      {captureRateLabel(item.captureIntervalSeconds)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    {item.ongoing ? (
                      <StatusPill tone="danger">En cours</StatusPill>
                    ) : (
                      <StatusPill tone="visible">Terminée</StatusPill>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
              {data && data.items.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      Aucune interruption sur cette période.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
              {!data && history.isLoading && (
                <Table.Tr>
                  <Table.Td colSpan={6}>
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
            {`${(data.page - 1) * LIMIT + 1} – ${Math.min(data.total, data.page * LIMIT)} sur ${data.total.toLocaleString("fr-FR")} interruptions`}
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

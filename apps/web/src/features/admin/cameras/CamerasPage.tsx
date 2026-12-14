import {
  Button,
  Card,
  CopyButton,
  Group,
  Menu,
  Modal,
  Pagination,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { IconCheck, IconCopy, IconDots, IconPlus, IconSearch } from "../../../components/ui-icons";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";
import { formatElapsed, formatFrequencyLabel, formatNumber } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";
import type { CameraItem, CameraTransferCredentials } from "@camera-ftp/shared";

const PAGE_SIZE = 10;
const OFFLINE_THRESHOLD_MS = 30 * 60 * 1000;

type Filter = "ALL" | "ACTIVE" | "OFFLINE" | "PENDING";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "ALL", label: "Tous" },
  { value: "ACTIVE", label: "Actives" },
  { value: "OFFLINE", label: "Hors ligne" },
  { value: "PENDING", label: "En attente" },
];

/** Statut effectif façon maquette : ACTIVE sans image depuis 30 min = hors ligne. */
function effectiveStatus(camera: CameraItem, now: number): Filter {
  if (camera.status === "PENDING") return "PENDING";
  if (camera.status === "OFFLINE" || camera.status === "SUSPENDED") return "OFFLINE";
  if (!camera.lastReceivedAt) return "PENDING";
  return now - new Date(camera.lastReceivedAt).getTime() > OFFLINE_THRESHOLD_MS
    ? "OFFLINE"
    : "ACTIVE";
}

const STATUS_LABELS: Record<Filter, string> = {
  ALL: "Tous",
  ACTIVE: "Active",
  OFFLINE: "Hors ligne",
  PENDING: "En attente",
};

/** Page Caméras (maquette « Caméras ») : KPI, filtres, tableau par client. */
export function CamerasPage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [clientId, setClientId] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [page, setPage] = useState(1);
  const [credentials, setCredentials] = useState<CameraTransferCredentials | null>(null);

  const resetMutation = useMutation({
    mutationFn: (cameraId: string) => consoleApi.resetTransferPassword(cameraId),
    onSuccess: (result) => {
      setCredentials(result);
      void queryClient.invalidateQueries({ queryKey: ["admin", "cameras"] });
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const cameras = useQuery({
    queryKey: ["admin", "cameras", debounced, clientId, page],
    queryFn: () =>
      consoleApi.cameras({
        page,
        limit: PAGE_SIZE,
        search: debounced || undefined,
        clientId: clientId || undefined,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  const clients = useQuery({
    queryKey: ["clients", "filter"],
    queryFn: () => clientsApi.list({ page: 1, limit: 100 }),
    staleTime: 300_000,
  });

  const now = Date.now();
  const items = cameras.data?.items ?? [];
  const filtered = useMemo(
    () => (filter === "ALL" ? items : items.filter((c) => effectiveStatus(c, now) === filter)),
    [items, filter, now],
  );
  const stats = useMemo(() => {
    const all = items;
    return {
      total: cameras.data?.total ?? 0,
      active: all.filter((c) => effectiveStatus(c, now) === "ACTIVE").length,
      offline: all.filter((c) => effectiveStatus(c, now) === "OFFLINE").length,
      pending: all.filter((c) => effectiveStatus(c, now) === "PENDING").length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, now, cameras.data?.total]);

  const clientCount = new Set(items.map((c) => c.clientId).filter(Boolean)).size;

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={1} fz={26}>
            Caméras
          </Title>
          <Text size="sm" c="dimmed">
            {stats.total} caméras réparties chez {clientCount} clients
          </Text>
        </div>
        {can(user, "cameras.manage") && (
          <Button
            component={Link}
            to="/admin/clients"
            leftSection={<IconPlus size={16} />}
          >
            Nouvelle caméra
          </Button>
        )}
      </Group>

      <SimpleGrid cols={{ base: 2, md: 4 }}>
        <Kpi label="Total" value={stats.total} hint="sur l'ensemble des clients" />
        <Kpi label="Actives" value={stats.active} hint="images reçues dans les 5 dernières minutes" />
        <Kpi label="En attente" value={stats.pending} hint="aucune image reçue depuis la création" />
        <Kpi label="Hors ligne" value={stats.offline} hint="seuil d'alerte : 30 minutes" />
      </SimpleGrid>

      <Group gap="sm" wrap="wrap">
        {FILTERS.map((f) => (
          <Button
            key={f.value}
            size="xs"
            radius="xl"
            variant={filter === f.value ? "filled" : "default"}
            onClick={() => {
              setFilter(f.value);
              setPage(1);
            }}
          >
            {f.label}
          </Button>
        ))}
        <TextInput
          placeholder="Rechercher une caméra, un client…"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          w={280}
          ml="auto"
          aria-label="Rechercher une caméra"
        />
        <SelectClient
          clients={clients.data?.items ?? []}
          value={clientId}
          onChange={(v) => {
            setClientId(v);
            setPage(1);
          }}
        />
      </Group>

      <Paper withBorder radius="lg">
        <Table.ScrollContainer minWidth={900}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead bg="gray.0">
              <Table.Tr>
                <Table.Th>Caméra</Table.Th>
                <Table.Th>Client</Table.Th>
                <Table.Th>Modèle</Table.Th>
                <Table.Th>Protocole</Table.Th>
                <Table.Th>Fréquence</Table.Th>
                <Table.Th>Dernière image</Table.Th>
                <Table.Th>État</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {filtered.map((camera) => {
                const status = effectiveStatus(camera, now);
                return (
                  <Table.Tr key={camera.id}>
                    <Table.Td>
                      <Text size="sm" fw={600}>
                        {camera.name}
                      </Text>
                      <Text size="xs" c="dimmed" ff="monospace">
                        {camera.serialNumber}
                      </Text>
                    </Table.Td>
                    <Table.Td>{camera.clientName ?? "—"}</Table.Td>
                    <Table.Td>{camera.model ?? "—"}</Table.Td>
                    <Table.Td>{camera.transferProtocol}</Table.Td>
                    <Table.Td>{formatFrequencyLabel(camera.captureIntervalSeconds)}</Table.Td>
                    <Table.Td>
                      {camera.lastReceivedAt
                        ? `il y a ${formatElapsed(camera.lastReceivedAt)}`
                        : "jamais"}
                    </Table.Td>
                    <Table.Td>
                      <Text
                        component="span"
                        size="sm"
                        fw={600}
                        c={status === "ACTIVE" ? "teal" : status === "OFFLINE" ? "orange" : "yellow"}
                      >
                        ● {STATUS_LABELS[status]}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      {can(user, "cameras.manage") && (
                        <Menu position="bottom-end">
                          <Menu.Target>
                            <Button variant="subtle" size="compact-xs" px={6} aria-label="Actions">
                              <IconDots size={16} />
                            </Button>
                          </Menu.Target>
                          <Menu.Dropdown>
                            <Menu.Item
                              component={Link}
                              to={camera.clientId ? `/admin/clients/${camera.clientId}` : "#"}
                            >
                              Voir le client
                            </Menu.Item>
                            {camera.transferAccount && (
                              <Menu.Item
                                disabled={resetMutation.isPending}
                                onClick={() => resetMutation.mutate(camera.id)}
                              >
                                Régénérer le mot de passe FTP
                              </Menu.Item>
                            )}
                          </Menu.Dropdown>
                        </Menu>
                      )}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
              {cameras.data && filtered.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={8}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      Aucune caméra ne correspond à ces critères.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        <Group justify="space-between" px="md" py="sm" style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}>
          <Text size="xs" c="dimmed">
            {cameras.data ? `${(cameras.data.page - 1) * PAGE_SIZE + 1} – ${Math.min(cameras.data.page * PAGE_SIZE, cameras.data.total)} sur ${cameras.data.total}` : ""}
          </Text>
          {cameras.data && cameras.data.total > PAGE_SIZE && (
            <Pagination total={Math.ceil(cameras.data.total / PAGE_SIZE)} value={page} onChange={setPage} size="sm" />
          )}
        </Group>
      </Paper>

      <Modal
        opened={!!credentials}
        onClose={() => setCredentials(null)}
        title="Identifiants de transfert régénérés"
        size="lg"
      >
        <Stack>
          <Text size="sm" c="orange" fw={600}>
            Notez le mot de passe maintenant : il ne sera plus affiché et pourra seulement être
            régénéré à nouveau.
          </Text>
          {credentials && (
            <Stack gap="xs">
              {(
                [
                  ["Utilisateur", credentials.username],
                  ["Mot de passe", credentials.password],
                  ["Dossier distant", credentials.homeDir],
                ] as [string, string][]
              ).map(([label, value]) => (
                <Group key={label} justify="space-between" wrap="nowrap">
                  <Text size="sm" c="dimmed" w={140}>
                    {label}
                  </Text>
                  <Group gap={4} wrap="nowrap">
                    <Text size="sm" ff="monospace" fw={600}>
                      {value}
                    </Text>
                    <CopyButton value={value} timeout={2000}>
                      {({ copied, copy }) => (
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          color={copied ? "teal" : "gray"}
                          leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                          onClick={copy}
                        >
                          {copied ? "Copié" : "Copier"}
                        </Button>
                      )}
                    </CopyButton>
                  </Group>
                </Group>
              ))}
            </Stack>
          )}
          <Group justify="flex-end">
            <Button onClick={() => setCredentials(null)}>Fermer</Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

function Kpi({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <Card withBorder radius="lg" padding="lg">
      <Stack gap={4}>
        <Text size="xs" fw={600} tt="uppercase" c="dimmed" style={{ letterSpacing: "0.05em" }}>
          {label}
        </Text>
        <Text fw={700} fz={28} lh={1.2}>
          {formatNumber(value)}
        </Text>
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      </Stack>
    </Card>
  );
}

function SelectClient({
  clients,
  value,
  onChange,
}: {
  clients: { id: string; name?: string; companyName?: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.currentTarget.value)}
      aria-label="Filtrer par client"
      style={{
        height: 36,
        borderRadius: 8,
        border: "1px solid #E2E8F0",
        padding: "0 12px",
        fontSize: 14,
        background: "#fff",
        maxWidth: 220,
      }}
    >
      <option value="">Tous les clients</option>
      {clients.map((c) => (
        <option key={c.id} value={c.id}>
          {c.companyName ?? c.name ?? c.id.slice(0, 8)}
        </option>
      ))}
    </select>
  );
}

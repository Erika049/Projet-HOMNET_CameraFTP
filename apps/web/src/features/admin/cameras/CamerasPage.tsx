import {
  Button,
  Card,
  CopyButton,
  Group,
  Menu,
  Modal,
  NumberInput,
  Pagination,
  Paper,
  Select,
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
import { Link, useSearchParams } from "react-router-dom";
import {
  CAMERA_MANAGED_STATUSES,
  CAMERA_MANUFACTURERS,
  CAMERA_PROTOCOLS,
  type CameraItem,
  type CameraManufacturer,
  type CameraSortField,
  type SortState,
  type CameraProtocol,
  type CameraTransferCredentials,
  type CreateCameraInput,
} from "@camera-ftp/shared";
import { IconCheck, IconCopy, IconDots, IconPlus, IconSearch } from "../../../components/ui-icons";
import { consoleApi } from "../../../lib/api/console";
import { SortableTh } from "../../../components/SortableTh";
import { TransferOwnershipModal } from "./TransferOwnershipModal";
import { clientsApi } from "../../../lib/api/identity";
import { formatElapsed, formatFrequencyLabel, formatNumber } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";

const PAGE_SIZE = 10;
const STATS_LIMIT = 100;
const OFFLINE_THRESHOLD_MS = 30 * 60 * 1000;

type Filter = "ALL" | "ACTIVE" | "OFFLINE" | "PENDING";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "ACTIVE", label: "Actives" },
  { value: "OFFLINE", label: "Hors ligne" },
  { value: "ALL", label: "Tous" },
  { value: "PENDING", label: "En attente" },
];

const STATUS_LABELS: Record<Filter, string> = {
  ALL: "Tous",
  ACTIVE: "Active",
  OFFLINE: "Hors ligne",
  PENDING: "En attente",
};

const MANAGED_STATUS_LABELS: Record<string, string> = {
  ACTIVE: "Active",
  OFFLINE: "Hors ligne",
  SUSPENDED: "Suspendue",
};

/** Statut effectif façon maquette : ACTIVE sans image depuis 30 min = hors ligne. */
function effectiveStatus(camera: CameraItem, now: number): Filter {
  if (camera.status === "PENDING" || camera.status === "DETACHED") {
    return camera.lastReceivedAt ? "OFFLINE" : "PENDING";
  }
  if (camera.status === "OFFLINE" || camera.status === "SUSPENDED") return "OFFLINE";
  if (!camera.lastReceivedAt) return "PENDING";
  return now - new Date(camera.lastReceivedAt).getTime() > OFFLINE_THRESHOLD_MS
    ? "OFFLINE"
    : "ACTIVE";
}

const EMPTY_FORM = {
  clientId: "",
  name: "",
  serialNumber: "",
  manufacturer: "HIKVISION" as CameraManufacturer,
  model: "",
  location: "",
  resolutionWidth: 1920,
  resolutionHeight: 1080,
  transferProtocol: "SFTP" as CameraProtocol,
  captureIntervalSeconds: 3,
};

/** Page Caméras (maquette « Caméras ») : KPI, filtres, tableau, création et actions. */
export function CamerasPage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [clientId, setClientId] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState<CameraSortField>>({
    sort: "createdAt",
    order: "desc",
  });
  const onSort = (next: SortState<CameraSortField>) => {
    setSort(next);
    setPage(1);
  };
  const [credentials, setCredentials] = useState<CameraTransferCredentials | null>(null);
  const [transferCamera, setTransferCamera] = useState<CameraItem | null>(null);
  const [params, setParams] = useSearchParams();
  // ?nouveau=1 vient du bouton « Nouvelle caméra » du tableau de bord.
  const [createOpen, setCreateOpen] = useState(
    () => params.get("nouveau") === "1" && can(user, "cameras.manage"),
  );
  useEffect(() => {
    if (params.has("nouveau")) {
      const next = new URLSearchParams(params);
      next.delete("nouveau");
      setParams(next, { replace: true });
    }
  }, [params, setParams]);
  const [form, setForm] = useState(EMPTY_FORM);
  // ?q= vient de la recherche globale de la console.
  const searchParam = params.get("q");
  useEffect(() => {
    if (searchParam !== null) setSearch(searchParam);
  }, [searchParam]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const cameras = useQuery({
    queryKey: ["admin", "cameras", debounced, clientId, page, sort],
    queryFn: () =>
      consoleApi.cameras({
        page,
        limit: PAGE_SIZE,
        search: debounced || undefined,
        clientId: clientId || undefined,
        sort,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  // KPI globaux : la liste paginée ne suffit pas, on charge un échantillon large.
  const statsQuery = useQuery({
    queryKey: ["admin", "cameras", "stats"],
    queryFn: () => consoleApi.cameras({ page: 1, limit: STATS_LIMIT }),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const clients = useQuery({
    queryKey: ["clients", "filter"],
    queryFn: () => clientsApi.list({ page: 1, limit: 100 }),
    staleTime: 300_000,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["admin", "cameras"] });

  const resetMutation = useMutation({
    mutationFn: (cameraId: string) => consoleApi.resetTransferPassword(cameraId),
    onSuccess: (result) => {
      setCredentials(result);
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "SUSPENDED" }) =>
      consoleApi.setCameraStatus(id, status),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Statut de la caméra mis à jour." });
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const createMutation = useMutation({
    mutationFn: (body: CreateCameraInput) => consoleApi.createCamera(body),
    onSuccess: (result) => {
      notifications.show({
        color: "teal",
        message: `Caméra « ${result.camera.name} » créée (en attente de première image).`,
      });
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      setCredentials(result.transferAccount);
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const now = Date.now();
  const items = cameras.data?.items ?? [];
  const filtered = useMemo(
    () => (filter === "ALL" ? items : items.filter((c) => effectiveStatus(c, now) === filter)),
    [items, filter, now],
  );

  const stats = useMemo(() => {
    const all = statsQuery.data?.items ?? [];
    return {
      total: statsQuery.data?.total ?? cameras.data?.total ?? 0,
      active: all.filter((c) => effectiveStatus(c, now) === "ACTIVE").length,
      offline: all.filter((c) => effectiveStatus(c, now) === "OFFLINE").length,
      pending: all.filter((c) => effectiveStatus(c, now) === "PENDING").length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statsQuery.data, cameras.data?.total, now]);

  const clientCount = new Set(
    (statsQuery.data?.items ?? items).map((c) => c.clientId).filter(Boolean),
  ).size;

  const canManage = can(user, "cameras.manage");

  const submitCreate = () => {
    createMutation.mutate({
      clientId: form.clientId,
      name: form.name.trim(),
      serialNumber: form.serialNumber.trim(),
      manufacturer: form.manufacturer,
      model: form.model.trim() || null,
      location: form.location.trim(),
      resolutionWidth: form.resolutionWidth,
      resolutionHeight: form.resolutionHeight,
      transferProtocol: form.transferProtocol,
      captureIntervalSeconds: form.captureIntervalSeconds,
    });
  };

  const createValid =
    !!form.clientId &&
    form.name.trim().length > 0 &&
    form.serialNumber.trim().length > 0 &&
    form.location.trim().length > 0 &&
    form.resolutionWidth > 0 &&
    form.resolutionHeight > 0;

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
        {canManage && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
            Nouvelle caméra
          </Button>
        )}
      </Group>

      <SimpleGrid cols={{ base: 2, md: 4 }}>
        <Kpi label="Total" value={stats.total} hint="sur l'ensemble des clients" />
        <Kpi
          label="Actives"
          value={stats.active}
          hint="images reçues dans les 5 dernières minutes"
        />
        <Kpi
          label="En attente"
          value={stats.pending}
          hint="aucune image reçue depuis la création"
        />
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
        <Select
          placeholder="Tous les clients"
          data={(clients.data?.items ?? []).map((c) => ({
            value: c.id,
            label: c.companyName,
          }))}
          value={clientId || null}
          onChange={(v) => {
            setClientId(v ?? "");
            setPage(1);
          }}
          clearable
          searchable
          w={220}
        />
      </Group>

      <Paper withBorder radius="lg">
        <Table.ScrollContainer minWidth={900}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead bg="gray.0">
              <Table.Tr>
                <SortableTh field="name" sort={sort} onSort={onSort}>
                  Caméra
                </SortableTh>
                <SortableTh field="client" sort={sort} onSort={onSort}>
                  Client
                </SortableTh>
                <SortableTh field="model" sort={sort} onSort={onSort}>
                  Modèle
                </SortableTh>
                <SortableTh field="captureInterval" sort={sort} onSort={onSort}>
                  Fréquence
                </SortableTh>
                <SortableTh field="lastImageAt" sort={sort} onSort={onSort} firstOrder="desc">
                  Dernière image
                </SortableTh>
                <SortableTh field="status" sort={sort} onSort={onSort}>
                  État
                </SortableTh>
                <SortableTh field="protocol" sort={sort} onSort={onSort}>
                  Protocole
                </SortableTh>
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
                    <Table.Td>{camera.clientName ?? "-"}</Table.Td>
                    <Table.Td>{camera.model ?? camera.manufacturer}</Table.Td>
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
                        c={
                          status === "ACTIVE" ? "teal" : status === "OFFLINE" ? "orange" : "yellow"
                        }
                      >
                        ● {STATUS_LABELS[status]}
                      </Text>
                    </Table.Td>
                    <Table.Td>{camera.transferProtocol}</Table.Td>
                    <Table.Td ta="right">
                      {canManage && (
                        <Menu position="bottom-end">
                          <Menu.Target>
                            <Button variant="subtle" size="compact-xs" px={6} aria-label="Actions">
                              <IconDots size={16} />
                            </Button>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {camera.clientId && (
                              <Menu.Item component={Link} to={`/admin/clients/${camera.clientId}`}>
                                Voir le client
                              </Menu.Item>
                            )}
                            {camera.transferAccount && (
                              <Menu.Item
                                disabled={resetMutation.isPending}
                                onClick={() => resetMutation.mutate(camera.id)}
                              >
                                Régénérer le mot de passe FTP
                              </Menu.Item>
                            )}
                            <Menu.Item onClick={() => setTransferCamera(camera)}>
                              Transférer à un autre client
                            </Menu.Item>
                            {camera.status !== "SUSPENDED" && camera.status !== "DETACHED" && (
                              <Menu.Item
                                disabled={statusMutation.isPending}
                                onClick={() =>
                                  statusMutation.mutate({ id: camera.id, status: "SUSPENDED" })
                                }
                              >
                                Suspendre la caméra
                              </Menu.Item>
                            )}
                            {camera.status === "SUSPENDED" && (
                              <Menu.Item
                                disabled={statusMutation.isPending}
                                onClick={() =>
                                  statusMutation.mutate({ id: camera.id, status: "ACTIVE" })
                                }
                              >
                                Remettre en service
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
        <Group
          justify="space-between"
          px="md"
          py="sm"
          style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}
        >
          <Text size="xs" c="dimmed">
            {cameras.data
              ? `${(cameras.data.page - 1) * PAGE_SIZE + 1} – ${Math.min(cameras.data.page * PAGE_SIZE, cameras.data.total)} sur ${cameras.data.total}`
              : ""}
          </Text>
          {cameras.data && cameras.data.total > PAGE_SIZE && (
            <Pagination
              total={Math.ceil(cameras.data.total / PAGE_SIZE)}
              value={page}
              onChange={setPage}
              size="sm"
            />
          )}
        </Group>
      </Paper>

      <Modal
        opened={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouvelle caméra"
        size="lg"
      >
        <Stack>
          <SimpleGrid cols={2}>
            <Select
              label="Client *"
              placeholder="Choisir un client"
              data={(clients.data?.items ?? []).map((c) => ({
                value: c.id,
                label: c.companyName,
              }))}
              value={form.clientId || null}
              onChange={(v) => setForm((f) => ({ ...f, clientId: v ?? "" }))}
              searchable
            />
            <TextInput
              label="Nom de la caméra *"
              placeholder="Ex. Caméra entrée"
              value={form.name}
              onChange={(e) => {
                const name = e.currentTarget.value;
                setForm((f) => ({ ...f, name }));
              }}
            />
            <TextInput
              label="Numéro de série *"
              placeholder="Ex. DS-2CD2143G2-I…"
              value={form.serialNumber}
              onChange={(e) => {
                const serialNumber = e.currentTarget.value;
                setForm((f) => ({ ...f, serialNumber }));
              }}
            />
            <Select
              label="Fabricant *"
              data={CAMERA_MANUFACTURERS.map((m) => ({ value: m, label: m }))}
              value={form.manufacturer}
              onChange={(v) =>
                setForm((f) => ({ ...f, manufacturer: (v ?? "HIKVISION") as CameraManufacturer }))
              }
              allowDeselect={false}
            />
            <TextInput
              label="Modèle"
              placeholder="Ex. DS-2CD2143G2-I"
              value={form.model}
              onChange={(e) => {
                const model = e.currentTarget.value;
                setForm((f) => ({ ...f, model }));
              }}
            />
            <TextInput
              label="Emplacement *"
              placeholder="Ex. Entrée principale"
              value={form.location}
              onChange={(e) => {
                const location = e.currentTarget.value;
                setForm((f) => ({ ...f, location }));
              }}
            />
            <NumberInput
              label="Largeur (px)"
              value={form.resolutionWidth}
              onChange={(v) => setForm((f) => ({ ...f, resolutionWidth: Number(v) || 0 }))}
              min={1}
              max={10000}
            />
            <NumberInput
              label="Hauteur (px)"
              value={form.resolutionHeight}
              onChange={(v) => setForm((f) => ({ ...f, resolutionHeight: Number(v) || 0 }))}
              min={1}
              max={10000}
            />
            <Select
              label="Protocole de transfert"
              description="Seul protocole accepté pour cette caméra. FTPS (TLS exigé) ou SFTP recommandés ; FTP si la caméra ne propose rien d'autre."
              data={CAMERA_PROTOCOLS.map((p) => ({ value: p, label: p }))}
              value={form.transferProtocol}
              onChange={(v) =>
                setForm((f) => ({ ...f, transferProtocol: (v ?? "SFTP") as CameraProtocol }))
              }
              allowDeselect={false}
            />
            <NumberInput
              label="Intervalle de capture (s)"
              description="Secondes entre deux images"
              value={form.captureIntervalSeconds}
              onChange={(v) => setForm((f) => ({ ...f, captureIntervalSeconds: Number(v) || 1 }))}
              min={1}
              max={3600}
            />
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            Un compte de transfert FTP est créé automatiquement ; ses identifiants seront affichés
            une seule fois après la création.
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button
              onClick={submitCreate}
              loading={createMutation.isPending}
              disabled={!createValid}
            >
              Créer la caméra
            </Button>
          </Group>
        </Stack>
      </Modal>

      <TransferOwnershipModal
        camera={transferCamera}
        onClose={() => setTransferCamera(null)}
        onTransferred={(result) => {
          setTransferCamera(null);
          notifications.show({
            color: "teal",
            message: `Caméra « ${result.camera.name} » transférée à ${result.transfer.toClientName}.`,
          });
          if (result.transferAccount) setCredentials(result.transferAccount);
          invalidate();
        }}
      />

      <CredentialsModal credentials={credentials} onClose={() => setCredentials(null)} />
    </Stack>
  );
}

function CredentialsModal({
  credentials,
  onClose,
}: {
  credentials: CameraTransferCredentials | null;
  onClose: () => void;
}) {
  return (
    <Modal opened={!!credentials} onClose={onClose} title="Identifiants de transfert" size="lg">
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
          <Button onClick={onClose}>Fermer</Button>
        </Group>
      </Stack>
    </Modal>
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

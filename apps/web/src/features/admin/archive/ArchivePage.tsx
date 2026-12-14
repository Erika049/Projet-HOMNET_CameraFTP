import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Group,
  Menu,
  Modal,
  Pagination,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  ARCHIVE_VISIBILITIES,
  RETENTION_STAGES,
  type ArchiveFolder,
  type ArchiveVisibility,
  type ArchiveVisibilityAction,
  type RetentionStage,
} from "@camera-ftp/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { IconArchive, IconDots, IconEye, IconEyeOff, IconRotate, IconTrash } from "../../../components/ui-icons";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";
import { formatBytes, formatDate, formatElapsed } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";

const STAGE_LABELS: Record<RetentionStage, string> = {
  CURRENT: "Courant",
  EXTENDED: "Prolongé",
  END_OF_RETENTION: "Fin de conservation",
  GRACE: "Délai de grâce",
  DELETED: "Supprimé",
};

const VISIBILITY_LABELS: Record<ArchiveVisibility, string> = {
  VISIBLE: "Visible",
  HIDDEN: "Masqué",
  ARCHIVED: "Archivé",
};

function folderActions(f: ArchiveFolder): ArchiveVisibilityAction[] {
  if (f.visibility === "ARCHIVED") return ["RESTORE"];
  if (f.visibility === "VISIBLE") return ["HIDE", "ARCHIVE"];
  return ["SHOW", "ARCHIVE"];
}

function conservationBadge(f: ArchiveFolder) {
  const dayMonth = (iso: string) => {
    const d = new Date(iso);
    return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  if (f.evidenceProtected)
    return { label: "Protection des preuves", color: "green" };
  switch (f.retentionStage) {
    case "CURRENT":
      return { label: `Courant · J7 le ${dayMonth(f.currentUntil)}`, color: "blue" };
    case "EXTENDED":
      return {
        label: `Prolongé · J37 le ${f.extendedUntil ? dayMonth(f.extendedUntil) : "-"}`,
        color: "blue",
      };
    case "END_OF_RETENTION":
      return { label: `Fin de conservation · J97 le ${dayMonth(f.retentionEndsAt)}`, color: "yellow" };
    case "GRACE":
      return { label: `Délai de grâce · suppression le ${dayMonth(f.retentionEndsAt)}`, color: "red" };
    default:
      return { label: "Supprimé", color: "gray" };
  }
}

const ACTION_META: Record<ArchiveVisibilityAction, { label: string; icon: typeof IconEye }> = {
  HIDE: { label: "Masquer", icon: IconEyeOff },
  SHOW: { label: "Rendre visible", icon: IconEye },
  ARCHIVE: { label: "Archiver", icon: IconArchive },
  RESTORE: { label: "Restaurer", icon: IconRotate },
};

/** Page Archivage (maquette « Archivage ») : dossiers J0, sélection multiple, actions groupées. */
export function ArchivePage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [clientId, setClientId] = useState("");
  const [cameraId, setCameraId] = useState("");
  const [stage, setStage] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<string | null>(null);
  const [dateTab, setDateTab] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ ids: string[]; action: ArchiveVisibilityAction } | null>(null);

  const clients = useQuery({
    queryKey: ["clients", "filter"],
    queryFn: () => clientsApi.list({ page: 1, limit: 100 }),
    staleTime: 300_000,
  });

  const cameras = useQuery({
    queryKey: ["admin", "cameras", "filter"],
    queryFn: () => consoleApi.cameras({ page: 1, limit: 100 }),
    staleTime: 60_000,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "archives", page, clientId, cameraId, stage, visibility, dateTab],
    queryFn: () =>
      consoleApi.folders({
        page,
        limit: 15,
        clientId: clientId || undefined,
        cameraId: cameraId || undefined,
        stage: (stage as never) || undefined,
        visibility: (visibility as never) || undefined,
        expiringWithinDays: dateTab === "expiring" ? 7 : undefined,
      }),
    placeholderData: keepPreviousData,
  });

  const mutation = useMutation({
    mutationFn: ({ ids, action }: { ids: string[]; action: ArchiveVisibilityAction }) =>
      Promise.all(ids.map((id) => consoleApi.setFolderVisibility(id, action))),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Dossiers mis à jour." });
      void queryClient.invalidateQueries({ queryKey: ["admin", "archives"] });
      setSelected(new Set());
      setConfirm(null);
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const canManage = can(user, "archives.manage");

  const requestAction = (ids: string[], action: ArchiveVisibilityAction) => {
    if (action === "ARCHIVE" || action === "HIDE") setConfirm({ ids, action });
    else mutation.mutate({ ids, action });
  };

  const toggleAll = (checked: boolean) =>
    setSelected(checked ? new Set((data?.items ?? []).map((f) => f.id)) : new Set());
  const toggleOne = (id: string, checked: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });

  const allChecked = (data?.items.length ?? 0) > 0 && selected.size === data?.items.length;

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={1} fz={26}>
            Archivage
          </Title>
          <Text size="sm" c="dimmed">
            Un dossier = une caméra × une journée de réception
          </Text>
        </div>
        {canManage && (
          <Group gap="xs">
            {(["SHOW", "HIDE", "ARCHIVE", "RESTORE"] as ArchiveVisibilityAction[]).map((a) => {
              const meta = ACTION_META[a];
              const Icon = meta.icon;
              return (
                <Button
                  key={a}
                  variant="default"
                  size="sm"
                  leftSection={<Icon size={16} />}
                  disabled={selected.size === 0 || mutation.isPending}
                  onClick={() => requestAction([...selected], a)}
                >
                  {meta.label}
                </Button>
              );
            })}
          </Group>
        )}
      </Group>

      <Group gap="sm" wrap="wrap" align="flex-end">
        <Select
          placeholder="Tous les clients"
          data={(clients.data?.items ?? []).map((c) => ({ value: c.id, label: c.companyName }))}
          value={clientId || null}
          onChange={(v) => {
            setClientId(v ?? "");
            setPage(1);
            setSelected(new Set());
          }}
          clearable
          searchable
          w={220}
        />
        <Select
          placeholder="Toutes les caméras"
          data={(cameras.data?.items ?? []).map((c) => ({
            value: c.id,
            label: c.clientName ? `${c.name} · ${c.clientName}` : c.name,
          }))}
          value={cameraId || null}
          onChange={(v) => {
            setCameraId(v ?? "");
            setPage(1);
            setSelected(new Set());
          }}
          clearable
          searchable
          w={240}
        />
        <Select
          placeholder="Étape : toutes"
          data={RETENTION_STAGES.map((s) => ({ value: s, label: STAGE_LABELS[s] }))}
          value={stage}
          onChange={(v) => {
            setStage(v);
            setPage(1);
            setSelected(new Set());
          }}
          clearable
          w={200}
        />
        <Select
          placeholder="Visibilité"
          data={ARCHIVE_VISIBILITIES.map((v) => ({ value: v, label: VISIBILITY_LABELS[v] }))}
          value={visibility}
          onChange={(v) => {
            setVisibility(v);
            setPage(1);
            setSelected(new Set());
          }}
          clearable
          w={160}
        />
        <SegmentedControl
          value={dateTab}
          onChange={(v) => {
            setDateTab(v);
            setPage(1);
            setSelected(new Set());
          }}
          data={[
            { value: "all", label: "Toutes les dates" },
            { value: "expiring", label: "Échéance < 7 jours" },
          ]}
        />
      </Group>

      <Paper withBorder radius="lg">
        <Table.ScrollContainer minWidth={960}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead bg="gray.0">
              <Table.Tr>
                <Table.Th w={44}>
                  {canManage && (
                    <Checkbox checked={allChecked} onChange={(e) => toggleAll(e.currentTarget.checked)} aria-label="Tout sélectionner" />
                  )}
                </Table.Th>
                <Table.Th>Jour (J0)</Table.Th>
                <Table.Th>Client</Table.Th>
                <Table.Th>Caméra</Table.Th>
                <Table.Th>Images</Table.Th>
                <Table.Th>Volume</Table.Th>
                <Table.Th>Visibilité</Table.Th>
                <Table.Th>Conservation</Table.Th>
                <Table.Th w={44} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {(data?.items ?? []).map((f) => {
                const pill = conservationBadge(f);
                const actions = folderActions(f);
                return (
                  <Table.Tr key={f.id}>
                    <Table.Td>
                      {canManage && <Checkbox checked={selected.has(f.id)} onChange={(e) => toggleOne(f.id, e.currentTarget.checked)} aria-label="Sélectionner" />}
                    </Table.Td>
                    <Table.Td fw={600}>{formatDate(f.day)}</Table.Td>
                    <Table.Td>{f.clientName ?? "-"}</Table.Td>
                    <Table.Td>{f.cameraName ?? "-"}</Table.Td>
                    <Table.Td>{f.imageCount.toLocaleString("fr-FR")}</Table.Td>
                    <Table.Td>{formatBytes(f.totalBytes)}</Table.Td>
                    <Table.Td>
                      <Text
                        component="span"
                        size="sm"
                        fw={600}
                        c={f.visibility === "VISIBLE" ? "teal" : "gray"}
                      >
                        ● {VISIBILITY_LABELS[f.visibility]}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Badge variant="light" color={pill.color} radius="xl" tt="none" fw={600}>
                        {pill.label}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      {canManage && (
                        <Menu position="bottom-end">
                          <Menu.Target>
                            <ActionIcon variant="subtle" color="gray" aria-label="Actions">
                              <IconDots size={18} />
                            </ActionIcon>
                          </Menu.Target>
                          <Menu.Dropdown>
                            {actions.map((a) => {
                              const meta = ACTION_META[a];
                              const Icon = meta.icon;
                              return (
                                <Menu.Item
                                  key={a}
                                  leftSection={<Icon size={16} />}
                                  disabled={mutation.isPending}
                                  onClick={() => requestAction([f.id], a)}
                                >
                                  {meta.label}
                                </Menu.Item>
                              );
                            })}
                          </Menu.Dropdown>
                        </Menu>
                      )}
                    </Table.Td>
                  </Table.Tr>
                );
              })}
              {!isLoading && data && data.items.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={9}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      Aucun dossier pour ces critères.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {data && data.total > 15 && (
          <Group justify="space-between" px="md" py="sm" style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}>
            <Text size="xs" c="dimmed">
              {(data.page - 1) * data.limit + 1} – {Math.min(data.page * data.limit, data.total)} sur {data.total}
            </Text>
            <Pagination total={data.totalPages} value={page} onChange={setPage} size="sm" />
          </Group>
        )}
      </Paper>

      <Paper
        withBorder
        radius="lg"
        p="md"
        style={{ background: "#FEF2F2", borderColor: "#FECACA", display: "flex", gap: 12, alignItems: "flex-start" }}
      >
        <IconTrash size={20} color="#EF4444" style={{ marginTop: 2, flexShrink: 0 }} />
        <div>
          <Text fw={600} size="sm" c="#991B1B">
            Suppression définitive
          </Text>
          <Text size="xs" c="#7F1D1D" style={{ lineHeight: 1.5 }}>
            Seulement à la fin du délai de grâce, après vérification automatique des exports en
            cours et des Protections des preuves. Masquer ou archiver ne supprime jamais rien.
          </Text>
        </div>
      </Paper>

      <Modal
        opened={!!confirm}
        onClose={() => setConfirm(null)}
        title={
          confirm?.action === "ARCHIVE"
            ? confirm.ids.length > 1
              ? `Archiver ${confirm.ids.length} dossier(s) ?`
              : "Archiver ce dossier ?"
            : confirm && confirm.ids.length > 1
              ? `Masquer ${confirm.ids.length} dossier(s) ?`
              : "Masquer ce dossier ?"
        }
      >
        <Stack>
          <Text size="sm">
            {confirm?.action === "ARCHIVE"
              ? "Les dossiers seront archivés : ils restent conservés mais n'apparaissent plus dans le parcours courant. Aucun fichier n'est supprimé."
              : "Les dossiers seront masqués pour le client. Aucun fichier n'est supprimé."}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setConfirm(null)}>
              Annuler
            </Button>
            <Button
              onClick={() => confirm && mutation.mutate(confirm)}
              loading={mutation.isPending}
            >
              Confirmer
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

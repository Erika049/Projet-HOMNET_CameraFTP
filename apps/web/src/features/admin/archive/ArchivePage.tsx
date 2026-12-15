import {
  ActionIcon,
  Button,
  Checkbox,
  Group,
  Menu,
  Modal,
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  Textarea,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  RETENTION_STAGES,
  type ArchiveFolder,
  type ArchiveVisibility,
  type ArchiveVisibilityAction,
  type FolderDeletionCheck,
  type RetentionStage,
} from "@camera-ftp/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StatusPill, type StatusPillTone } from "../../../components/StatusPill";
import { IconArchive, IconDots, IconEye, IconEyeOff, IconRotate, IconTrash } from "../../../components/ui-icons";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";
import { formatBytes, formatDate } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";

const STAGE_LABELS: Record<RetentionStage, string> = {
  CURRENT: "Courant",
  EXTENDED: "Prolongé",
  END_OF_RETENTION: "Fin de conservation",
  GRACE: "Délai de grâce",
  DELETED: "Supprimé",
};

const VISIBILITY_PILLS: Record<ArchiveVisibility, { label: string; tone: StatusPillTone }> = {
  VISIBLE: { label: "Visible", tone: "visible" },
  HIDDEN: { label: "Masqué", tone: "masked" },
  ARCHIVED: { label: "Archivé", tone: "masked" },
};

function folderActions(f: ArchiveFolder): ArchiveVisibilityAction[] {
  if (f.visibility === "ARCHIVED") return ["RESTORE"];
  if (f.visibility === "VISIBLE") return ["HIDE", "ARCHIVE"];
  return ["SHOW", "ARCHIVE"];
}

const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function conservationPill(f: ArchiveFolder): { label: string; tone: StatusPillTone } {
  if (f.evidenceProtected) return { label: "Protection des preuves", tone: "protected" };
  switch (f.retentionStage) {
    case "CURRENT":
      return { label: `Courant · J7 le ${dayMonth(f.currentUntil)}`, tone: "info" };
    case "EXTENDED":
      return {
        label: `Prolongé · J37 le ${f.extendedUntil ? dayMonth(f.extendedUntil) : "-"}`,
        tone: "info",
      };
    case "END_OF_RETENTION":
      return { label: `Fin de conservation · J97 le ${dayMonth(f.retentionEndsAt)}`, tone: "warning" };
    case "GRACE":
      return { label: `Délai de grâce · suppression le ${dayMonth(f.retentionEndsAt)}`, tone: "danger" };
    default:
      return { label: "Supprimé", tone: "masked" };
  }
}

const ACTION_META: Record<ArchiveVisibilityAction, { label: string; icon: typeof IconEye }> = {
  HIDE: { label: "Masquer", icon: IconEyeOff },
  SHOW: { label: "Rendre visible", icon: IconEye },
  ARCHIVE: { label: "Archiver", icon: IconArchive },
  RESTORE: { label: "Restaurer", icon: IconRotate },
};

const DATE_TABS = [
  { value: "all", label: "Toutes les dates" },
  { value: "expiring", label: "Échéance < 7 jours" },
];

/** Page Archivage (maquette « Archivage ») : dossiers J0, sélection multiple, actions groupées. */
export function ArchivePage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [clientId, setClientId] = useState("");
  const [cameraId, setCameraId] = useState("");
  const [stage, setStage] = useState<string | null>(null);
  const [dateTab, setDateTab] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<{ ids: string[]; action: ArchiveVisibilityAction } | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<ArchiveFolder | null>(null);
  const [purgeReason, setPurgeReason] = useState("");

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
    queryKey: ["admin", "archives", page, clientId, cameraId, stage, dateTab],
    queryFn: () =>
      consoleApi.folders({
        page,
        limit: 15,
        clientId: clientId || undefined,
        cameraId: cameraId || undefined,
        stage: (stage as never) || undefined,
        expiringWithinDays: dateTab === "expiring" ? 7 : undefined,
      }),
    placeholderData: keepPreviousData,
  });

  const mutation = useMutation({
    mutationFn: async ({ ids, action }: { ids: string[]; action: ArchiveVisibilityAction }) => {
      const results = await Promise.allSettled(
        ids.map((id) => consoleApi.setFolderVisibility(id, action)),
      );
      const failed = results.filter((r) => r.status === "rejected").length;
      if (failed > 0 && failed === ids.length) {
        const first = results.find((r) => r.status === "rejected");
        throw first && first.status === "rejected" ? first.reason : new Error("Action impossible.");
      }
      return { done: ids.length - failed, failed };
    },
    onSuccess: ({ done, failed }) => {
      if (failed > 0) {
        notifications.show({
          color: "orange",
          message: `${done} dossier(s) mis à jour, ${failed} ignoré(s) (action impossible pour leur état).`,
        });
      } else {
        notifications.show({ color: "teal", message: "Dossiers mis à jour." });
      }
      void queryClient.invalidateQueries({ queryKey: ["admin", "archives"] });
      setSelected(new Set());
      setConfirm(null);
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const purgeCheck = useQuery({
    queryKey: ["admin", "archives", "deletion-check", purgeTarget?.id],
    queryFn: () => consoleApi.folderDeletionCheck(purgeTarget!.id),
    enabled: !!purgeTarget,
  });

  const purgeMutation = useMutation({
    mutationFn: ({ id, overrideReason }: { id: string; overrideReason?: string }) =>
      consoleApi.purgeFolder(id, { overrideReason }),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Dossier supprimé définitivement." });
      void queryClient.invalidateQueries({ queryKey: ["admin", "archives"] });
      setPurgeTarget(null);
      setPurgeReason("");
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const canManage = can(user, "archives.manage");

  const requestAction = (ids: string[], action: ArchiveVisibilityAction) => {
    const folders = (data?.items ?? []).filter((f) => ids.includes(f.id));
    const allowed = folders.filter((f) => folderActions(f).includes(action)).map((f) => f.id);
    const skipped = ids.length - allowed.length;
    if (allowed.length === 0) {
      notifications.show({
        color: "gray",
        message: "Aucun dossier sélectionné ne peut recevoir cette action.",
      });
      return;
    }
    if (skipped > 0) {
      notifications.show({
        color: "gray",
        message: `${skipped} dossier(s) ignoré(s) : action impossible pour leur état.`,
      });
    }
    if (action === "ARCHIVE" || action === "HIDE") setConfirm({ ids: allowed, action });
    else mutation.mutate({ ids: allowed, action });
  };

  const resetFilters = (fn: () => void) => () => {
    fn();
    setPage(1);
    setSelected(new Set());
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
          <Title order={1} fz={24} fw={700} c="#1E293B">
            Archivage
          </Title>
          <Text size="sm" c="#94A3B8">
            Un dossier = une caméra × une journée de réception
          </Text>
        </div>
        {canManage && (
          <Group gap={8}>
            {(["SHOW", "HIDE", "ARCHIVE", "RESTORE"] as ArchiveVisibilityAction[]).map((a) => {
              const meta = ACTION_META[a];
              const Icon = meta.icon;
              return (
                <Button
                  key={a}
                  variant="default"
                  size="sm"
                  leftSection={<Icon size={16} />}
                  disabled={mutation.isPending}
                  onClick={() => {
                    if (selected.size === 0) {
                      notifications.show({
                        color: "gray",
                        message: "Cochez d'abord un ou plusieurs dossiers dans le tableau.",
                      });
                      return;
                    }
                    requestAction([...selected], a);
                  }}
                >
                  {meta.label}
                </Button>
              );
            })}
          </Group>
        )}
      </Group>

      <Group gap={12} wrap="wrap" align="center">
        <Select
          placeholder="Tous les clients"
          data={(clients.data?.items ?? []).map((c) => ({ value: c.id, label: c.companyName }))}
          value={clientId || null}
          onChange={(v) => resetFilters(() => setClientId(v ?? ""))()}
          clearable
          searchable
          w={180}
        />
        <Select
          placeholder="Toutes les caméras"
          data={(cameras.data?.items ?? []).map((c) => ({
            value: c.id,
            label: c.clientName ? `${c.name} · ${c.clientName}` : c.name,
          }))}
          value={cameraId || null}
          onChange={(v) => resetFilters(() => setCameraId(v ?? ""))()}
          clearable
          searchable
          w={200}
        />
        <Select
          placeholder="Étape : toutes"
          data={RETENTION_STAGES.map((s) => ({ value: s, label: STAGE_LABELS[s] }))}
          value={stage}
          onChange={(v) => resetFilters(() => setStage(v))()}
          clearable
          w={180}
        />
        <div
          style={{
            display: "flex",
            gap: 4,
            background: "#F1F5F9",
            padding: 4,
            borderRadius: 8,
          }}
        >
          {DATE_TABS.map((t) => (
            <UnstyledButton
              key={t.value}
              onClick={() => resetFilters(() => setDateTab(t.value))()}
              style={{
                padding: "6px 14px",
                borderRadius: 6,
                fontSize: 13,
                fontWeight: 500,
                color: dateTab === t.value ? "#FFFFFF" : "#94A3B8",
                background: dateTab === t.value ? "#2563EB" : "transparent",
              }}
            >
              {t.label}
            </UnstyledButton>
          ))}
        </div>
      </Group>

      <Paper
        withBorder
        radius={10}
        style={{ borderColor: "#E2E8F0", overflow: "hidden" }}
      >
        <Table.ScrollContainer minWidth={960}>
          <Table
            verticalSpacing={0}
            highlightOnHover
            styles={{
              table: { borderCollapse: "collapse" },
              thead: { backgroundColor: "#F8FAFC" },
              th: {
                padding: "14px 20px",
                fontSize: 11,
                textTransform: "uppercase",
                color: "#94A3B8",
                fontWeight: 600,
                letterSpacing: "0.5px",
                borderBottom: "1px solid #E2E8F0",
              },
              td: {
                padding: "16px 20px",
                fontSize: 13,
                borderBottom: "1px solid #E2E8F0",
                verticalAlign: "middle",
              },
              tbody: {
                "tr:last-child td": { borderBottom: "none" },
              },
            }}
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={40}>
                  {canManage && (
                    <Checkbox
                      checked={allChecked}
                      onChange={(e) => toggleAll(e.currentTarget.checked)}
                      aria-label="Tout sélectionner"
                    />
                  )}
                </Table.Th>
                <Table.Th>Jour (J0)</Table.Th>
                <Table.Th>Client</Table.Th>
                <Table.Th>Caméra</Table.Th>
                <Table.Th>Images</Table.Th>
                <Table.Th>Volume</Table.Th>
                <Table.Th>Visibilité</Table.Th>
                <Table.Th>Conservation</Table.Th>
                <Table.Th w={40} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {(data?.items ?? []).map((f) => {
                const conservation = conservationPill(f);
                const visibility = VISIBILITY_PILLS[f.visibility];
                const actions = folderActions(f);
                return (
                  <Table.Tr key={f.id}>
                    <Table.Td>
                      {canManage && (
                        <Checkbox
                          checked={selected.has(f.id)}
                          onChange={(e) => toggleOne(f.id, e.currentTarget.checked)}
                          aria-label="Sélectionner"
                        />
                      )}
                    </Table.Td>
                    <Table.Td fw={500}>{formatDate(f.day)}</Table.Td>
                    <Table.Td>{f.clientName ?? "-"}</Table.Td>
                    <Table.Td>{f.cameraName ?? "-"}</Table.Td>
                    <Table.Td>{f.imageCount.toLocaleString("fr-FR")}</Table.Td>
                    <Table.Td>{formatBytes(f.totalBytes)}</Table.Td>
                    <Table.Td>
                      <StatusPill tone={visibility.tone}>{visibility.label}</StatusPill>
                    </Table.Td>
                    <Table.Td>
                      <StatusPill tone={conservation.tone}>{conservation.label}</StatusPill>
                    </Table.Td>
                    <Table.Td>
                      {canManage && (
                        <Menu position="bottom-end">
                          <Menu.Target>
                            <ActionIcon
                              variant="subtle"
                              color="gray"
                              aria-label="Actions"
                              styles={{ root: { "&:hover": { backgroundColor: "#F1F5F9" } } }}
                            >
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
                            {f.retentionStage !== "DELETED" && (
                              <Menu.Item
                                color="red"
                                leftSection={<IconTrash size={16} />}
                                disabled={mutation.isPending}
                                onClick={() => {
                                  setPurgeTarget(f);
                                  setPurgeReason("");
                                }}
                              >
                                Supprimer définitivement
                              </Menu.Item>
                            )}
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
                    <Text size="sm" c="#94A3B8" ta="center" py="lg">
                      Aucun dossier pour ces critères.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {data && data.total > 15 && (
          <Group
            justify="space-between"
            px="md"
            py="sm"
            style={{ borderTop: "1px solid #F1F5F9" }}
          >
            <Text size="xs" c="#94A3B8">
              {(data.page - 1) * data.limit + 1} – {Math.min(data.page * data.limit, data.total)} sur{" "}
              {data.total}
            </Text>
            <Pagination total={data.totalPages} value={page} onChange={setPage} size="sm" />
          </Group>
        )}
      </Paper>

      <Paper
        withBorder
        radius={10}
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

      <Modal
        opened={!!purgeTarget}
        onClose={() => setPurgeTarget(null)}
        title="Suppression définitive du dossier"
      >
        {purgeTarget && (
          <Stack>
            <Text size="sm">
              {purgeTarget.clientName ?? "Client"} · {purgeTarget.cameraName ?? "Caméra"} ·{" "}
              {formatDate(purgeTarget.day)} — {purgeTarget.imageCount.toLocaleString("fr-FR")}{" "}
              image(s), {formatBytes(purgeTarget.totalBytes)}.
            </Text>
            {purgeCheck.isLoading && (
              <Text size="sm" c="dimmed">
                Vérification des blocages…
              </Text>
            )}
            {purgeCheck.data && purgeCheck.data.blockers.length > 0 && (
              <Paper withBorder radius={8} p="sm" style={{ background: "#FEF2F2", borderColor: "#FECACA" }}>
                <Stack gap={4}>
                  {purgeCheck.data.blockers.map((b) => (
                    <Text key={b} size="sm" c="#991B1B">
                      • {b}
                    </Text>
                  ))}
                </Stack>
              </Paper>
            )}
            {purgeCheck.data && purgeCheck.data.canDelete && !purgeCheck.data.retentionOver && (
              <Textarea
                label="Motif de dérogation *"
                description="La conservation n'est pas échue : ce motif sera tracé dans le journal d'audit."
                value={purgeReason}
                onChange={(e) => setPurgeReason(e.currentTarget.value)}
                minRows={2}
                autosize
              />
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setPurgeTarget(null)}>
                Annuler
              </Button>
              <Button
                color="red"
                disabled={
                  !purgeCheck.data?.canDelete ||
                  purgeCheck.isLoading ||
                  (!purgeCheck.data.retentionOver && purgeReason.trim().length < 3)
                }
                loading={purgeMutation.isPending}
                onClick={() =>
                  purgeMutation.mutate({
                    id: purgeTarget.id,
                    overrideReason: purgeReason.trim() || undefined,
                  })
                }
              >
                Supprimer définitivement
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}

import {
  Button,
  Card,
  Group,
  Pagination,
  Paper,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  DEMANDE_KIND_LABELS,
  type DemandeItem,
  type DemandeKind,
  type DemandeSortField,
  type SortState,
} from "@camera-ftp/shared";
import { SortableTh } from "../../../components/SortableTh";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { StatusPill, type StatusPillTone } from "../../../components/StatusPill";
import { consoleApi } from "../../../lib/api/console";
import { formatBytes } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";
import { EvidenceActions } from "./EvidenceActions";
import { ExportCreateModal } from "./ExportCreateModal";

type Tab = "pending" | "ongoing" | "history";

const TABS: { value: Tab; label: string }[] = [
  { value: "pending", label: "À traiter" },
  { value: "ongoing", label: "En cours" },
  { value: "history", label: "Historique" },
];

const EXPORT_STATUS: Record<string, { label: string; tone: StatusPillTone }> = {
  REQUESTED: { label: "À traiter", tone: "warning" },
  APPROVED: { label: "Approuvée", tone: "info" },
  PROCESSING: { label: "En cours", tone: "info" },
  READY: { label: "Prête", tone: "protected" },
  REJECTED: { label: "Refusée", tone: "danger" },
  EXPIRED: { label: "Expirée", tone: "masked" },
  FAILED: { label: "Échec", tone: "danger" },
};

const EVIDENCE_STATUS: Record<string, { label: string; tone: StatusPillTone }> = {
  REQUESTED: { label: "À valider", tone: "warning" },
  ACTIVE: { label: "Active", tone: "protected" },
  REJECTED: { label: "Refusée", tone: "danger" },
  EXPIRED: { label: "Expirée", tone: "masked" },
  LIFTED: { label: "Levée", tone: "masked" },
};

const statusOf = (it: DemandeItem) =>
  it.kind === "EVIDENCE" && it.status === "ACTIVE" && it.evidence?.renewalRequested
    ? { label: "Renouvellement demandé", tone: "warning" as StatusPillTone }
    : ((it.kind === "EXPORT" ? EXPORT_STATUS : EVIDENCE_STATUS)[it.status] ?? {
        label: it.status,
        tone: "masked" as StatusPillTone,
      });

const pad = (n: number) => String(n).padStart(2, "0");
const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
};
const dayMonthYear = (iso: string) => {
  const d = new Date(iso);
  return `${dayMonth(iso)}/${d.getFullYear()}`;
};
const dayMonthTime = (iso: string) => {
  const d = new Date(iso);
  return `${dayMonth(iso)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        padding: "12px 0",
        borderBottom: "1px solid #F1F5F9",
        fontSize: 13,
      }}
    >
      <span style={{ color: "#94A3B8" }}>{label}</span>
      <span style={{ fontWeight: 500, color: "#1E293B", textAlign: "right" }}>{value}</span>
    </div>
  );
}

/** Page Demandes (maquette « Demandes ») : liste à gauche, détail et décision à droite. */
export function RequestsPage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  // ?tab=&id=KIND-uuid viennent de la recherche globale de la console.
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const t = params.get("tab");
    return TABS.some((x) => x.value === t) ? (t as Tab) : "pending";
  });
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState<DemandeSortField>>({
    sort: "receivedAt",
    order: "desc",
  });
  const onSort = (next: SortState<DemandeSortField>) => {
    setSort(next);
    setPage(1);
  };
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get("id"));
  const [reason, setReason] = useState("");
  const [creating, setCreating] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "requests", tab, page, sort],
    queryFn: () =>
      consoleApi.requests({ tab, page, limit: 15, sort: sort.sort, order: sort.order }),
    placeholderData: keepPreviousData,
    // Archive en préparation : la liste se rafraîchit jusqu'à ce qu'elle soit prête.
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (it) => it.kind === "EXPORT" && (it.status === "APPROVED" || it.status === "PROCESSING"),
      )
        ? 10_000
        : false,
  });

  const items = data?.items ?? [];
  const selected = items.find((it) => `${it.kind}-${it.id}` === selectedId) ?? items[0] ?? null;

  useEffect(() => {
    if (items.length && !items.some((it) => `${it.kind}-${it.id}` === selectedId)) {
      setSelectedId(`${items[0]!.kind}-${items[0]!.id}`);
    }
  }, [items, selectedId]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "requests"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
  };

  const act = useMutation({
    mutationFn: async ({ item, approve }: { item: DemandeItem; approve: boolean }) =>
      approve ? consoleApi.approveExport(item.id) : consoleApi.rejectExport(item.id, reason.trim()),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Demande traitée." });
      setReason("");
      setSelectedId(null);
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const download = useMutation({
    mutationFn: (item: DemandeItem) => consoleApi.exportDownloadLink(item.id),
    onSuccess: (link) => window.location.assign(link.url),
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const canDecide = can(user, "exports.validate");
  const counts = data?.counts ?? { pending: 0, ongoing: 0, history: 0 };
  const countOf = (t: Tab) =>
    t === "pending" ? counts.pending : t === "ongoing" ? counts.ongoing : counts.history;

  const requester = selected?.detailLines.find((d) => d.label === "Demandé par")?.value;
  const decidable = selected?.status === "REQUESTED";
  const ev = selected?.kind === "EVIDENCE" ? selected.evidence : null;
  const ex = selected?.kind === "EXPORT" ? selected.export : null;
  const onEvidenceDone = () => {
    setSelectedId(null);
    invalidate();
  };

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <div>
          <Title order={1} fz={24} fw={700}>
            Demandes
          </Title>
          <Text size="sm" c="#94A3B8">
            Exports d'archives et Protections des preuves à traiter
          </Text>
        </div>
        {canDecide && <Button onClick={() => setCreating(true)}>Créer un export</Button>}
      </Group>

      <ExportCreateModal
        opened={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          notifications.show({
            color: "teal",
            message: "Export créé : l'archive est en préparation.",
          });
          setTab("ongoing");
          setPage(1);
          setSelectedId(`EXPORT-${id}`);
          invalidate();
        }}
      />

      <div style={{ display: "flex", gap: 24, borderBottom: "1px solid #E2E8F0" }}>
        {TABS.map((t) => (
          <UnstyledButton
            key={t.value}
            onClick={() => {
              setTab(t.value);
              setPage(1);
              setSelectedId(null);
              setReason("");
            }}
            style={{
              padding: "12px 4px",
              fontSize: 13,
              fontWeight: tab === t.value ? 600 : 500,
              color: tab === t.value ? "#2563EB" : "#94A3B8",
              borderBottom: tab === t.value ? "2px solid #2563EB" : "2px solid transparent",
              marginBottom: -1,
            }}
          >
            {t.label} ({countOf(t.value)})
          </UnstyledButton>
        ))}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(0, 1.5fr) minmax(0, 1fr)",
          gap: 24,
          alignItems: "start",
        }}
        className="demandes-grid"
      >
        <Paper withBorder radius={10} style={{ borderColor: "#E2E8F0", overflow: "hidden" }}>
          <Table.ScrollContainer minWidth={560}>
            <Table
              verticalSpacing={0}
              highlightOnHover
              styles={{
                thead: { backgroundColor: "#F8FAFC" },
                th: {
                  padding: "12px 20px",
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
                  <SortableTh field="kind" sort={sort} onSort={onSort}>
                    Type
                  </SortableTh>
                  <SortableTh field="client" sort={sort} onSort={onSort}>
                    Client · Caméra
                  </SortableTh>
                  <SortableTh field="period" sort={sort} onSort={onSort} firstOrder="desc">
                    Période
                  </SortableTh>
                  <SortableTh field="receivedAt" sort={sort} onSort={onSort} firstOrder="desc">
                    Reçue le
                  </SortableTh>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {items.map((it) => {
                  const key = `${it.kind}-${it.id}`;
                  const isSelected = selected && key === `${selected.kind}-${selected.id}`;
                  return (
                    <Table.Tr
                      key={key}
                      onClick={() => {
                        setSelectedId(key);
                        setReason("");
                      }}
                      style={{
                        cursor: "pointer",
                        background: isSelected ? "#EFF6FF" : undefined,
                      }}
                    >
                      <Table.Td>
                        <StatusPill tone={it.kind === "EXPORT" ? "info" : "warning"}>
                          {DEMANDE_KIND_LABELS[it.kind]}
                        </StatusPill>
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm" fw={600} c="#1E293B">
                          {it.clientName ?? "-"}
                        </Text>
                        <Text size="xs" c="#94A3B8">
                          {it.scopeLabel}
                        </Text>
                      </Table.Td>
                      <Table.Td fw={500}>
                        {dayMonth(it.periodStart)} → {dayMonth(it.periodEnd)}
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" c="#94A3B8">
                          {dayMonthTime(it.receivedAt)}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
                {!isLoading && items.length === 0 && (
                  <Table.Tr>
                    <Table.Td colSpan={4}>
                      <Text size="sm" c="#94A3B8" ta="center" py="lg">
                        Aucune demande dans cet onglet.
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                )}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
          {data && data.total > data.limit && (
            <Group
              justify="space-between"
              px="md"
              py="sm"
              style={{ borderTop: "1px solid #F1F5F9" }}
            >
              <Text size="xs" c="#94A3B8">
                {(data.page - 1) * data.limit + 1} – {Math.min(data.page * data.limit, data.total)}{" "}
                sur {data.total}
              </Text>
              <Pagination
                total={Math.ceil(data.total / data.limit)}
                value={page}
                onChange={setPage}
                size="sm"
              />
            </Group>
          )}
        </Paper>

        <Card withBorder radius={10} padding="lg" style={{ borderColor: "#E2E8F0" }}>
          {selected ? (
            <>
              <div style={{ marginBottom: 20 }}>
                <Text fw={700} fz={16} c="#1E293B">
                  {DEMANDE_KIND_LABELS[selected.kind]} · {selected.clientName ?? "-"}
                </Text>
                <Text size="xs" c="#94A3B8">
                  Demandé{requester ? ` par ${requester}` : ""} le{" "}
                  {dayMonthTime(selected.receivedAt)}
                </Text>
              </div>

              <DetailRow label="Caméra" value={selected.cameraName ?? selected.scopeLabel} />
              <DetailRow
                label="Période"
                value={`${dayMonthTime(selected.periodStart)} → ${dayMonthTime(selected.periodEnd)}`}
              />
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  padding: "12px 0",
                  fontSize: 13,
                }}
              >
                <span style={{ color: "#94A3B8" }}>Statut</span>
                <StatusPill tone={statusOf(selected).tone}>{statusOf(selected).label}</StatusPill>
              </div>
              {selected.detailLines
                .filter((d) => !["Demandé par", "Motif"].includes(d.label))
                .map((d) => (
                  <DetailRow key={d.label} label={d.label} value={d.value} />
                ))}
              {ev?.protectedUntil && (
                <DetailRow label="Protégée jusqu'au" value={dayMonthYear(ev.protectedUntil)} />
              )}
              {ev && selected?.status !== "REQUESTED" && (
                <DetailRow
                  label="Paiement"
                  value={ev.isPaid ? "Reçu" : "En attente (protection provisoire)"}
                />
              )}
              {ev && ev.renewalCount > 0 && (
                <DetailRow label="Renouvellements" value={String(ev.renewalCount)} />
              )}
              {ev?.validatedBy && <DetailRow label="Décision par" value={ev.validatedBy} />}
              {ex && <DetailRow label="Origine" value={ex.originLabel} />}
              {ex?.readyAt && (
                <DetailRow label="Archive prête le" value={dayMonthTime(ex.readyAt)} />
              )}
              {ex?.sizeBytes != null && (
                <DetailRow label="Taille de l'archive" value={formatBytes(ex.sizeBytes)} />
              )}
              {ex?.downloadUntil && (
                <DetailRow
                  label={ex.downloadable ? "Téléchargeable jusqu'au" : "Archive supprimée le"}
                  value={dayMonthTime(ex.downloadUntil)}
                />
              )}
              {ex?.failureReason && <DetailRow label="Motif de l'échec" value={ex.failureReason} />}

              <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #F1F5F9" }}>
                <Text size="xs" fw={600} c="#1E293B" mb={6}>
                  Motif
                </Text>
                <Text size="sm" c="#1E293B" style={{ lineHeight: 1.5, marginBottom: 16 }}>
                  {selected.reason ?? "-"}
                </Text>

                {selected.kind === "EVIDENCE" &&
                  (canDecide ? (
                    <EvidenceActions item={selected} onDone={onEvidenceDone} />
                  ) : (
                    <Text size="xs" c="#94A3B8">
                      Votre rôle ne permet pas de traiter cette demande.
                    </Text>
                  ))}
                {selected.kind === "EXPORT" && canDecide && decidable && (
                  <>
                    <TextInput
                      label="Motif en cas de refus"
                      placeholder="Obligatoire pour informer le client…"
                      value={reason}
                      onChange={(e) => setReason(e.currentTarget.value)}
                      mb="md"
                    />
                    <div style={{ display: "flex", gap: 12 }}>
                      <Button
                        variant="default"
                        flex={1}
                        styles={{
                          root: {
                            borderColor: "#FECACA",
                            color: "#B91C1C",
                            "&:hover": { backgroundColor: "#FEF2F2" },
                          },
                        }}
                        disabled={act.isPending || !reason.trim()}
                        onClick={() => act.mutate({ item: selected, approve: false })}
                      >
                        Refuser
                      </Button>
                      <Button
                        flex={1}
                        loading={act.isPending}
                        onClick={() => act.mutate({ item: selected, approve: true })}
                      >
                        Valider et préparer l'archive
                      </Button>
                    </div>
                  </>
                )}
                {selected.kind === "EXPORT" && canDecide && ex?.downloadable && (
                  <Button
                    fullWidth
                    loading={download.isPending}
                    onClick={() => download.mutate(selected)}
                  >
                    Télécharger l'archive
                  </Button>
                )}
                {selected.kind === "EXPORT" &&
                  (!canDecide || !decidable) &&
                  !(canDecide && ex?.downloadable) && (
                    <Text size="xs" c="#94A3B8">
                      {decidable
                        ? "Votre rôle ne permet pas de traiter cette demande."
                        : selected.status === "APPROVED" || selected.status === "PROCESSING"
                          ? "Archive en préparation : elle sera téléchargeable ici dès qu'elle sera prête."
                          : "Demande déjà traitée."}
                    </Text>
                  )}
              </div>
            </>
          ) : (
            <Text size="sm" c="#94A3B8" ta="center" py="xl">
              Sélectionnez une demande pour voir le détail.
            </Text>
          )}
        </Card>
      </div>

      <style>{`
        @media (max-width: 900px) {
          .demandes-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
    </Stack>
  );
}

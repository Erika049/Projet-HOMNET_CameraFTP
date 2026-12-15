import {
  Button,
  Card,
  Checkbox,
  Group,
  NumberInput,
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
import type { DemandeItem, DemandeKind } from "@camera-ftp/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { StatusPill, type StatusPillTone } from "../../../components/StatusPill";
import { consoleApi } from "../../../lib/api/console";
import { can, useSession } from "../../../lib/session";

type Tab = "pending" | "ongoing" | "history";

const TABS: { value: Tab; label: string }[] = [
  { value: "pending", label: "À traiter" },
  { value: "ongoing", label: "En cours" },
  { value: "history", label: "Historique" },
];

const KIND_LABELS: Record<DemandeKind, string> = { EXPORT: "Export", EVIDENCE: "Preuves" };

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
  (it.kind === "EXPORT" ? EXPORT_STATUS : EVIDENCE_STATUS)[it.status] ?? {
    label: it.status,
    tone: "masked" as StatusPillTone,
  };

const pad = (n: number) => String(n).padStart(2, "0");
const dayMonth = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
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
  const [tab, setTab] = useState<Tab>("pending");
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [evidenceDays, setEvidenceDays] = useState(30);
  const [evidencePaid, setEvidencePaid] = useState(false);
  const [renewDays, setRenewDays] = useState(30);
  const [liftReason, setLiftReason] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "requests", tab, page],
    queryFn: () => consoleApi.requests({ tab, page, limit: 15 }),
    placeholderData: keepPreviousData,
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

  const resetDecision = () => {
    setReason("");
    setEvidenceDays(30);
    setEvidencePaid(false);
    setRenewDays(30);
    setLiftReason("");
  };

  const act = useMutation({
    mutationFn: async ({ item, approve }: { item: DemandeItem; approve: boolean }) => {
      if (item.kind === "EXPORT") {
        return approve
          ? consoleApi.approveExport(item.id)
          : consoleApi.rejectExport(item.id, reason.trim());
      }
      return consoleApi.rejectEvidence(item.id, reason.trim());
    },
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Demande traitée." });
      resetDecision();
      setSelectedId(null);
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const validateEvidence = useMutation({
    mutationFn: () =>
      consoleApi.validateEvidence(selected!.id, {
        protectedDays: evidenceDays,
        isPaid: evidencePaid,
      }),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Protection des preuves activée." });
      resetDecision();
      setSelectedId(null);
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const renewEvidence = useMutation({
    mutationFn: () => consoleApi.renewEvidence(selected!.id, renewDays),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Protection renouvelée." });
      resetDecision();
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const liftEvidence = useMutation({
    mutationFn: () => consoleApi.liftEvidence(selected!.id, liftReason.trim()),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Protection levée." });
      resetDecision();
      invalidate();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const canDecide = can(user, "exports.validate");
  const counts = data?.counts ?? { pending: 0, ongoing: 0, history: 0 };
  const countOf = (t: Tab) =>
    t === "pending" ? counts.pending : t === "ongoing" ? counts.ongoing : counts.history;

  const requester = selected?.detailLines.find((d) => d.label === "Demandé par")?.value;
  const decidable = selected?.status === "REQUESTED";

  return (
    <Stack gap="lg">
      <div>
        <Title order={1} fz={24} fw={700}>
          Demandes
        </Title>
        <Text size="sm" c="#94A3B8">
          Exports d'archives et Protections des preuves à traiter
        </Text>
      </div>

      <div style={{ display: "flex", gap: 24, borderBottom: "1px solid #E2E8F0" }}>
        {TABS.map((t) => (
          <UnstyledButton
            key={t.value}
            onClick={() => {
              setTab(t.value);
              setPage(1);
              setSelectedId(null);
              resetDecision();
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
                  <Table.Th>Type</Table.Th>
                  <Table.Th>Client · Caméra</Table.Th>
                  <Table.Th>Période</Table.Th>
                  <Table.Th>Reçue le</Table.Th>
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
                        resetDecision();
                      }}
                      style={{
                        cursor: "pointer",
                        background: isSelected ? "#EFF6FF" : undefined,
                      }}
                    >
                      <Table.Td>
                        <StatusPill tone={it.kind === "EXPORT" ? "info" : "warning"}>
                          {KIND_LABELS[it.kind]}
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
                {(data.page - 1) * data.limit + 1} –{" "}
                {Math.min(data.page * data.limit, data.total)} sur {data.total}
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
                  {KIND_LABELS[selected.kind]} · {selected.clientName ?? "-"}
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

              <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #F1F5F9" }}>
                <Text size="xs" fw={600} c="#1E293B" mb={6}>
                  Motif
                </Text>
                <Text size="sm" c="#1E293B" style={{ lineHeight: 1.5, marginBottom: 16 }}>
                  {selected.reason ?? "-"}
                </Text>

                {canDecide && decidable && (
                  <>
                    {selected.kind === "EVIDENCE" && (
                      <>
                        <NumberInput
                          label="Durée de protection (jours)"
                          description="Période pendant laquelle la suppression est suspendue."
                          min={1}
                          max={3650}
                          value={evidenceDays}
                          onChange={(v) => setEvidenceDays(Number(v) || 30)}
                          mb="md"
                        />
                        <Checkbox
                          label="Prestation réglée"
                          checked={evidencePaid}
                          onChange={(e) => setEvidencePaid(e.currentTarget.checked)}
                          mb="md"
                        />
                      </>
                    )}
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
                        loading={act.isPending || validateEvidence.isPending}
                        onClick={() =>
                          selected.kind === "EVIDENCE"
                            ? validateEvidence.mutate()
                            : act.mutate({ item: selected, approve: true })
                        }
                      >
                        {selected.kind === "EXPORT"
                          ? "Valider et préparer l'archive"
                          : "Valider la protection"}
                      </Button>
                    </div>
                  </>
                )}

                {canDecide && selected.kind === "EVIDENCE" && selected.status === "ACTIVE" && (
                  <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid #F1F5F9" }}>
                    {selected.renewalRequested && (
                      <>
                        <Text size="xs" fw={600} c="#1E293B" mb={6}>
                          Renouvellement demandé par le client
                        </Text>
                        <Group gap="sm" align="flex-end" mb="md">
                          <NumberInput
                            label="Prolongation (jours)"
                            min={1}
                            max={3650}
                            value={renewDays}
                            onChange={(v) => setRenewDays(Number(v) || 30)}
                            style={{ flex: 1 }}
                          />
                          <Button
                            loading={renewEvidence.isPending}
                            onClick={() => renewEvidence.mutate()}
                          >
                            Accorder
                          </Button>
                        </Group>
                      </>
                    )}
                    <TextInput
                      label="Motif de levée"
                      placeholder="Obligatoire pour lever la protection…"
                      value={liftReason}
                      onChange={(e) => setLiftReason(e.currentTarget.value)}
                      mb="md"
                    />
                    <Button
                      variant="default"
                      fullWidth
                      styles={{
                        root: {
                          borderColor: "#FECACA",
                          color: "#B91C1C",
                          "&:hover": { backgroundColor: "#FEF2F2" },
                        },
                      }}
                      disabled={liftEvidence.isPending || !liftReason.trim()}
                      onClick={() => liftEvidence.mutate()}
                    >
                      Lever la protection
                    </Button>
                  </div>
                )}

                {(!canDecide || !decidable) && !(canDecide && selected.kind === "EVIDENCE" && selected.status === "ACTIVE") && (
                  <Text size="xs" c="#94A3B8">
                    {decidable ? "Votre rôle ne permet pas de traiter cette demande." : "Demande déjà traitée."}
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

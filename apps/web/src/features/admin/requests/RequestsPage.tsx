import {
  Badge,
  Button,
  Group,
  Modal,
  Pagination,
  Paper,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { DEMANDE_KINDS, type DemandeItem, type DemandeKind } from "@camera-ftp/shared";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { consoleApi } from "../../../lib/api/console";
import { formatDate } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";

const EXPORT_STATUS_LABELS: Record<string, string> = {
  REQUESTED: "Demandée",
  APPROVED: "Approuvée",
  REJECTED: "Refusée",
  PROCESSING: "En cours",
  READY: "Prête",
  EXPIRED: "Expirée",
  FAILED: "Échec",
};

const EVIDENCE_STATUS_LABELS: Record<string, string> = {
  REQUESTED: "À valider",
  ACTIVE: "Active",
  REJECTED: "Refusée",
  EXPIRED: "Expirée",
  LIFTED: "Levée",
};

const KIND_LABELS: Record<DemandeKind, string> = { EXPORT: "Exports", EVIDENCE: "Protections" };

function statusColor(kind: DemandeKind, status: string): string {
  if (kind === "EVIDENCE") {
    if (status === "ACTIVE") return "green";
    if (status === "REQUESTED") return "yellow";
    return "gray";
  }
  if (status === "READY" || status === "APPROVED") return "green";
  if (status === "PROCESSING") return "blue";
  if (status === "REJECTED" || status === "FAILED") return "red";
  return "yellow";
}

interface PendingAction {
  item: DemandeItem;
  approve: boolean;
}

/** Page Demandes : exports (approbation/refus) et protections des preuves (validation). */
export function RequestsPage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<DemandeKind>("EXPORT");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState("pending");
  const [action, setAction] = useState<PendingAction | null>(null);
  const [reason, setReason] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "requests", kind, page],
    queryFn: () => consoleApi.requests({ kind, page, limit: 15 }),
    placeholderData: keepPreviousData,
  });

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: ["admin", "requests"] });

  const act = useMutation({
    mutationFn: async ({ item, approve, reason }: PendingAction & { reason: string }) => {
      if (item.kind === "EXPORT") {
        return approve ? consoleApi.approveExport(item.id) : consoleApi.rejectExport(item.id, reason);
      }
      return approve ? consoleApi.validateEvidence(item.id) : consoleApi.rejectEvidence(item.id, reason);
    },
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Demande traitée." });
      setAction(null);
      setReason("");
      invalidate();
      void queryClient.invalidateQueries({ queryKey: ["admin", "dashboard"] });
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const canDecide = can(user, "exports.validate");
  const labels = kind === "EXPORT" ? EXPORT_STATUS_LABELS : EVIDENCE_STATUS_LABELS;

  const items = (data?.items ?? []).filter((it) => {
    if (tab === "pending") return it.status === "REQUESTED";
    if (tab === "ongoing")
      return it.kind === "EXPORT"
        ? ["APPROVED", "PROCESSING", "READY"].includes(it.status)
        : it.status === "ACTIVE";
    return true;
  });

  const pendingCount = data?.counts.pending ?? 0;

  return (
    <Stack gap="lg">
      <div>
        <Title order={1} fz={26}>
          Demandes
        </Title>
        <Text size="sm" c="dimmed">
          Exports d'images et protections des preuves — chaque décision est consignée au journal.
        </Text>
      </div>

      <Group gap="xs">
        <SegmentedControl
          value={kind}
          onChange={(v) => {
            setKind(v as DemandeKind);
            setPage(1);
            setTab("pending");
          }}
          data={DEMANDE_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))}
        />
        <Group gap={4}>
          {[
            { value: "pending", label: `À traiter${pendingCount ? ` (${pendingCount})` : ""}` },
            { value: "ongoing", label: "En cours" },
            { value: "all", label: "Toutes" },
          ].map((t) => (
            <Button
              key={t.value}
              size="xs"
              variant={tab === t.value ? "filled" : "subtle"}
              color={tab === t.value ? "blue" : "gray"}
              onClick={() => setTab(t.value)}
            >
              {t.label}
            </Button>
          ))}
        </Group>
      </Group>

      <Paper withBorder radius="lg">
        <Table.ScrollContainer minWidth={860}>
          <Table verticalSpacing="sm" highlightOnHover>
            <Table.Thead bg="gray.0">
              <Table.Tr>
                <Table.Th>Période</Table.Th>
                <Table.Th>Client</Table.Th>
                <Table.Th>Caméras</Table.Th>
                <Table.Th>Reçue le</Table.Th>
                <Table.Th>Statut</Table.Th>
                <Table.Th>Détails</Table.Th>
                {canDecide && <Table.Th w={110} />}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {items.map((it) => (
                <Table.Tr key={`${it.kind}-${it.id}`}>
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {formatDate(it.periodStart)} → {formatDate(it.periodEnd)}
                    </Text>
                  </Table.Td>
                  <Table.Td>{it.clientName ?? "—"}</Table.Td>
                  <Table.Td>{it.scopeLabel}</Table.Td>
                  <Table.Td>{formatDate(it.receivedAt)}</Table.Td>
                  <Table.Td>
                    <Badge
                      variant="light"
                      color={statusColor(it.kind, it.status)}
                      radius="xl"
                      tt="none"
                      fw={600}
                    >
                      {labels[it.status] ?? it.status}
                    </Badge>
                  </Table.Td>
                  <Table.Td>
                    {it.detailLines.map((d) => (
                      <Text key={d.label} size="xs" c="dimmed">
                        {d.label} : {d.value}
                      </Text>
                    ))}
                    {it.incidentReference && (
                      <Text size="xs" c="dimmed">
                        Réf. incident : {it.incidentReference}
                      </Text>
                    )}
                  </Table.Td>
                  {canDecide && (
                    <Table.Td>
                      {it.status === "REQUESTED" && (
                        <Group gap={4} wrap="nowrap">
                          <Button
                            size="compact-xs"
                            color="teal"
                            variant="light"
                            onClick={() => setAction({ item: it, approve: true })}
                          >
                            {it.kind === "EXPORT" ? "Approuver" : "Valider"}
                          </Button>
                          <Button
                            size="compact-xs"
                            color="red"
                            variant="subtle"
                            onClick={() => setAction({ item: it, approve: false })}
                          >
                            Refuser
                          </Button>
                        </Group>
                      )}
                    </Table.Td>
                  )}
                </Table.Tr>
              ))}
              {items.length === 0 && !isLoading && (
                <Table.Tr>
                  <Table.Td colSpan={7}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      Aucune demande pour ces critères.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        {data && data.total > data.limit && (
          <Group justify="space-between" px="md" py="sm" style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}>
            <Text size="xs" c="dimmed">
              {(data.page - 1) * data.limit + 1} – {Math.min(data.page * data.limit, data.total)} sur {data.total}
            </Text>
            <Pagination total={Math.ceil(data.total / data.limit)} value={page} onChange={setPage} size="sm" />
          </Group>
        )}
      </Paper>

      <Modal
        opened={!!action}
        onClose={() => setAction(null)}
        title={
          action
            ? `${action.approve ? (action.item.kind === "EXPORT" ? "Approuver" : "Valider") : "Refuser"} — ${action.item.clientName ?? "client"}`
            : ""
        }
      >
        <Stack>
          <Text size="sm">
            {action?.approve
              ? action.item.kind === "EXPORT"
                ? "L'export sera approuvé et la préparation démarrera."
                : "La protection des preuves sera activée sur la période demandée."
              : "La demande sera refusée. Le client sera informé."}
          </Text>
          {!action?.approve && (
            <TextInput
              label="Motif du refus"
              placeholder="Obligatoire pour informer le client…"
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
            />
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={() => setAction(null)}>
              Annuler
            </Button>
            <Button
              color={action?.approve ? "teal" : "red"}
              disabled={!action?.approve && !reason.trim()}
              onClick={() =>
                action && act.mutate({ ...action, reason: reason.trim() })
              }
              loading={act.isPending}
            >
              {action?.approve
                ? action.item.kind === "EXPORT"
                  ? "Approuver"
                  : "Valider"
                : "Refuser"}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

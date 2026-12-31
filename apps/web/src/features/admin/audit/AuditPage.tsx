import {
  Avatar,
  Badge,
  Button,
  Group,
  Pagination,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import {
  AUDIT_ACTIONS,
  type AuditCategory,
  type AuditLogEntry,
  type AuditSortField,
  type SortState,
} from "@camera-ftp/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { SortableTh } from "../../../components/SortableTh";
import { IconDownload } from "../../../components/ui-icons";
import { auditApi } from "../../../lib/api/identity";
import { formatDateTimeSeconds, initials } from "../../../lib/identity-format";
import { can, useSession } from "../../../lib/session";
import { POLL_IDLE_MS } from "../../../lib/polling";

const LIMIT = 25;
const PERIODS = [
  { value: "1", label: "Dernières 24 heures" },
  { value: "7", label: "7 derniers jours" },
  { value: "30", label: "30 derniers jours" },
  { value: "all", label: "Tout l'historique" },
];
const ACTION_OPTIONS = Object.entries(AUDIT_ACTIONS)
  .map(([value, { label }]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label, "fr"));

/** Journal d'audit (IAM-07, maquette 9) : lecture seule, filtres, pagination et export CSV. */
export function AuditPage() {
  const { data: user } = useSession();
  const [params] = useSearchParams();
  const clientId = params.get("clientId") ?? undefined;
  const [actor, setActor] = useState<string | null>(null);
  const [action, setAction] = useState<string | null>(null);
  const [period, setPeriod] = useState("7");
  const [category, setCategory] = useState<"ALL" | AuditCategory>("ALL");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState<AuditSortField>>({
    sort: "occurredAt",
    order: "desc",
  });
  const onSort = (next: SortState<AuditSortField>) => {
    setSort(next);
    setPage(1);
  };

  const from = useMemo(
    () => (period === "all" ? undefined : new Date(Date.now() - Number(period) * 86_400_000)),
    [period],
  );
  const query = {
    page,
    limit: LIMIT,
    clientId,
    actorUserId: actor ?? undefined,
    action: action ?? undefined,
    category: category === "ALL" ? undefined : category,
    from,
    sort: sort.sort,
    order: sort.order,
  };
  const actors = useQuery({ queryKey: ["audit-actors"], queryFn: auditApi.actors });
  const list = useQuery({
    queryKey: ["audit", clientId, actor, action, period, category, page, sort],
    refetchInterval: POLL_IDLE_MS,
    queryFn: () => auditApi.search(query),
    placeholderData: keepPreviousData,
  });
  const data = list.data;
  const resetPage =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPage(1);
    };

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={1} fz={26}>
            Journal d'audit
          </Title>
          <Text size="sm" c="dimmed">
            Toutes les actions sensibles, horodatées en heure de Douala. Le journal ne peut pas être
            modifié.
          </Text>
        </div>
        {can(user, "audit.export") && (
          <Button
            component="a"
            href={auditApi.exportUrl(query)}
            variant="default"
            leftSection={<IconDownload size={16} />}
          >
            Exporter en CSV
          </Button>
        )}
      </Group>

      <Paper withBorder radius="md" p="md">
        <Group gap="md" align="flex-end" wrap="wrap">
          <Select
            label="Utilisateur"
            placeholder="Tous les utilisateurs"
            data={(actors.data ?? []).map((a) => ({ value: a.id, label: a.label }))}
            value={actor}
            onChange={resetPage(setActor)}
            clearable
            searchable
            w={220}
          />
          <Select
            w={240}
            label="Action"
            placeholder="Toutes les actions"
            data={ACTION_OPTIONS}
            value={action}
            onChange={resetPage(setAction)}
            clearable
            searchable
          />
          <Select
            w={200}
            label="Période"
            data={PERIODS}
            value={period}
            onChange={(v) => resetPage(setPeriod)(v ?? "7")}
            allowDeselect={false}
          />
          <div>
            <Text size="sm" fw={500} mb={4}>
              Gravité
            </Text>
            <SegmentedControl
              size="sm"
              value={category}
              onChange={(v) => resetPage(setCategory)(v as typeof category)}
              data={[
                { value: "ALL", label: "Toutes" },
                { value: "SECURITY", label: "Sécurité" },
                { value: "DATA", label: "Données" },
                { value: "CONFIGURATION", label: "Configuration" },
              ]}
            />
          </div>
        </Group>
        {clientId && (
          <Text size="xs" c="dimmed" mt="sm">
            Filtré sur un client.{" "}
            <Text component="a" href="/admin/journal" size="xs" c="homnet.6">
              Retirer le filtre
            </Text>
          </Text>
        )}
      </Paper>

      <Paper withBorder radius="md">
        <Table.ScrollContainer minWidth={880}>
          <Table verticalSpacing="sm" horizontalSpacing="md">
            <Table.Thead bg="gray.0">
              <Table.Tr>
                <SortableTh field="occurredAt" sort={sort} onSort={onSort} firstOrder="desc">
                  Date et heure
                </SortableTh>
                <SortableTh field="actor" sort={sort} onSort={onSort}>
                  Utilisateur
                </SortableTh>
                <SortableTh field="action" sort={sort} onSort={onSort}>
                  Action
                </SortableTh>
                <SortableTh field="target" sort={sort} onSort={onSort}>
                  Cible
                </SortableTh>
                <SortableTh field="ipAddress" sort={sort} onSort={onSort}>
                  Adresse IP
                </SortableTh>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data?.items.map((e) => (
                <Table.Tr key={e.id}>
                  <Table.Td ff="monospace" fz="xs" style={{ whiteSpace: "nowrap" }}>
                    {formatDateTimeSeconds(e.occurredAt)}
                  </Table.Td>
                  <Table.Td>
                    <Group gap={8} wrap="nowrap">
                      <Avatar
                        size={26}
                        radius="xl"
                        color={e.actorUserId ? "homnet" : "gray"}
                        variant="light"
                      >
                        <Text size="10px" fw={700}>
                          {e.actorUserId ? initials(e.actorLabel) : "-"}
                        </Text>
                      </Avatar>
                      <Text size="sm">{e.actorLabel}</Text>
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <ActionBadge entry={e} />
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed" lineClamp={1}>
                      {e.targetLabel ?? "-"}
                    </Text>
                    {e.reason && (
                      <Text size="xs" c="dimmed" fs="italic" lineClamp={1}>
                        {e.reason}
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td ff="monospace" fz="xs">
                    {e.ip ?? "-"}
                  </Table.Td>
                </Table.Tr>
              ))}
              {data && data.items.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={5}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      Aucun événement sur cette période.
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
            {data && data.total
              ? `${(data.page - 1) * LIMIT + 1} – ${Math.min(data.total, data.page * LIMIT)} sur ${data.total.toLocaleString("fr-FR")} événements`
              : ""}
          </Text>
          {data && data.total > LIMIT && (
            <Pagination
              total={Math.ceil(data.total / LIMIT)}
              value={page}
              onChange={setPage}
              size="sm"
            />
          )}
        </Group>
      </Paper>
    </Stack>
  );
}

function ActionBadge({ entry }: { entry: AuditLogEntry }) {
  const color =
    entry.result === "FAILURE" || /disabled|terminated|reuse|denied|blocked/.test(entry.action)
      ? "red"
      : entry.action === "auth.login.success"
        ? "teal"
        : entry.category === "CONFIGURATION" || /password|contact_changed|role/.test(entry.action)
          ? "orange"
          : "blue";
  const metadataLabel = entry.action === "auth.login.success" ? " (OTP)" : "";
  return (
    <Badge
      color={color}
      variant="light"
      radius="xl"
      tt="none"
      fw={600}
      leftSection="●"
      styles={{ section: { fontSize: 7 } }}
    >
      {entry.actionLabel}
      {metadataLabel}
    </Badge>
  );
}

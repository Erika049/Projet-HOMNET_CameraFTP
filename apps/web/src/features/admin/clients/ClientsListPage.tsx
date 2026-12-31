import {
  Button,
  Group,
  Pagination,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import {
  CLIENT_STATUS_LABELS,
  type ClientSortField,
  type ClientStatus,
  type SortState,
} from "@camera-ftp/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { IconPlus, IconSearch } from "../../../components/ui-icons";
import { ClientStatusBadge } from "../../../components/StatusBadge";
import { SortableTh } from "../../../components/SortableTh";
import { clientsApi } from "../../../lib/api/identity";
import { formatPhone } from "../../../lib/identity-format";
import { can, useSession } from "../../../lib/session";
import { ClientCreateModal } from "./ClientCreateModal";
import { POLL_IDLE_MS } from "../../../lib/polling";

const LIMIT = 20;

/** Liste des clients (maquette « Clients ») avec recherche, filtre d'état et création. */
export function ClientsListPage() {
  const { data: user } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // ?q= vient de la recherche de l'en-tête ; ?nouveau=1 du bouton « Nouveau client » du tableau de bord.
  const initialSearch = params.get("q") ?? "";
  const [search, setSearch] = useState(initialSearch);
  const [debounced, setDebounced] = useState(initialSearch.trim());
  const [status, setStatus] = useState<ClientStatus | null>(null);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState<ClientSortField>>({ sort: "code", order: "asc" });
  const onSort = (next: SortState<ClientSortField>) => {
    setSort(next);
    setPage(1);
  };
  const [creating, setCreating] = useState(
    () => params.get("nouveau") === "1" && can(user, "clients.create"),
  );

  // Nouvelle recherche depuis l'en-tête alors que la page est déjà ouverte.
  const headerSearch = params.get("q");
  useEffect(() => {
    if (headerSearch !== null) setSearch(headerSearch);
  }, [headerSearch]);

  // Le paramètre a servi : on le retire pour qu'un rechargement ne rouvre pas la fenêtre.
  useEffect(() => {
    if (params.has("nouveau")) {
      const next = new URLSearchParams(params);
      next.delete("nouveau");
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const query = useQuery({
    queryKey: ["clients", debounced, status, page, sort],
    refetchInterval: POLL_IDLE_MS,
    queryFn: () =>
      clientsApi.list({
        search: debounced || undefined,
        status: status ?? undefined,
        page,
        limit: LIMIT,
        sort: sort.sort,
        order: sort.order,
      }),
    placeholderData: keepPreviousData,
  });
  const data = query.data;
  const from = data && data.total ? (data.page - 1) * data.limit + 1 : 0;
  const to = data ? Math.min(data.total, data.page * data.limit) : 0;

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={1} fz={26}>
            Clients
          </Title>
          <Text size="sm" c="dimmed">
            {data ? `${data.total} client${data.total > 1 ? "s" : ""}` : " "}
          </Text>
        </div>
        {can(user, "clients.create") && (
          <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
            Nouveau client
          </Button>
        )}
      </Group>

      <Group gap="sm">
        <TextInput
          placeholder="Nom, code, identifiant ou contact"
          leftSection={<IconSearch size={16} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          w={340}
          aria-label="Rechercher un client"
        />
        <Select
          placeholder="Tous les états"
          data={Object.entries(CLIENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))}
          value={status}
          onChange={(v) => {
            setStatus(v as ClientStatus | null);
            setPage(1);
          }}
          clearable
          w={200}
          aria-label="Filtrer par état"
        />
      </Group>

      <Paper withBorder radius="md">
        <Table.ScrollContainer minWidth={760}>
          <Table verticalSpacing="sm" horizontalSpacing="md" highlightOnHover>
            <Table.Thead bg="gray.0">
              <Table.Tr>
                <SortableTh field="code" sort={sort} onSort={onSort}>
                  Code
                </SortableTh>
                <SortableTh field="name" sort={sort} onSort={onSort}>
                  Client
                </SortableTh>
                <SortableTh field="contactName" sort={sort} onSort={onSort}>
                  Contact
                </SortableTh>
                <SortableTh field="login" sort={sort} onSort={onSort}>
                  Identifiant
                </SortableTh>
                <SortableTh field="status" sort={sort} onSort={onSort}>
                  État
                </SortableTh>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data?.items.map((c) => (
                <Table.Tr
                  key={c.id}
                  style={{ cursor: "pointer" }}
                  onClick={() => navigate(`/admin/clients/${c.id}`)}
                >
                  <Table.Td ff="monospace" fz="sm">
                    {c.code}
                  </Table.Td>
                  <Table.Td fw={600}>{c.companyName}</Table.Td>
                  <Table.Td>
                    <Text size="sm">{c.contactName ?? "-"}</Text>
                    <Text size="xs" c="dimmed">
                      {formatPhone(c.phone)}
                    </Text>
                  </Table.Td>
                  <Table.Td ff="monospace" fz="sm">
                    {c.login}
                  </Table.Td>
                  <Table.Td>
                    <ClientStatusBadge status={c.status} accessEndsAt={c.accessEndsAt} />
                  </Table.Td>
                  <Table.Td ta="right">
                    <Button
                      component={Link}
                      to={`/admin/clients/${c.id}`}
                      variant="default"
                      size="xs"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Ouvrir
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
              {data && data.items.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Text size="sm" c="dimmed" ta="center" py="lg">
                      {debounced || status
                        ? "Aucun client ne correspond à ces critères."
                        : "Aucun client pour le moment."}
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
            {data ? `${from} – ${to} sur ${data.total}` : ""}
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

      <ClientCreateModal
        opened={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => navigate(`/admin/clients/${id}`)}
      />
    </Stack>
  );
}

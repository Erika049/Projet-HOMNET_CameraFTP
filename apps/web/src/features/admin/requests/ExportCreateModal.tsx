import {
  Alert,
  Button,
  Group,
  Modal,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import {
  adminExportCreateSchema,
  EXPORT_DOWNLOAD_DAYS,
  EXPORT_MAX_PERIOD_DAYS,
} from "@camera-ftp/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { IconAlert } from "../../../components/ui-icons";
import { errorMessage } from "../../../lib/api-client";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";

const ALL_CAMERAS = "all";

const STATUS_HINT: Record<string, string> = {
  TERMINATED: "résilié",
  SUSPENDED: "suspendu",
  DISABLED: "désactivé",
};

/** Bornes d'une journée en heure de Douala (UTC+1), comme le reste de la console. */
const dayStart = (day: string) => `${day}T00:00:00+01:00`;
const dayEnd = (day: string) => `${day}T23:59:59+01:00`;
const today = () =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "Africa/Douala" }).format(new Date());

/**
 * Création d'un export par HOMNET (CON-05, PC-9) : pour un client actif à sa demande, ou pour
 * un client résilié ou expiré pendant sa fenêtre d'export. L'export est validé d'office et
 * l'archive est préparée automatiquement ; le serveur vérifie la fenêtre et la présence d'images.
 */
export function ExportCreateModal({
  opened,
  onClose,
  onCreated,
}: {
  opened: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [clientId, setClientId] = useState<string | null>(null);
  const [clientLabel, setClientLabel] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [cameraId, setCameraId] = useState<string>(ALL_CAMERAS);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setClientId(null);
    setClientLabel(null);
    setSearch("");
    setCameraId(ALL_CAMERAS);
    setFrom("");
    setTo("");
    setReason("");
    setError(null);
  }, [opened]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Tous statuts : un client résilié reste exportable pendant sa fenêtre (PC-9).
  const clients = useQuery({
    queryKey: ["clients", "export-target", debounced],
    queryFn: () => clientsApi.list({ page: 1, limit: 20, search: debounced || undefined }),
    enabled: opened,
    staleTime: 60_000,
  });

  const cameras = useQuery({
    queryKey: ["admin", "cameras", "export-target", clientId],
    queryFn: () => consoleApi.cameras({ page: 1, limit: 100, clientId: clientId! }),
    enabled: opened && clientId !== null,
    staleTime: 60_000,
  });

  const clientOptions = useMemo(() => {
    const list = (clients.data?.items ?? []).map((c) => ({
      value: c.id,
      label: `${c.companyName} · ${c.code}${STATUS_HINT[c.status] ? ` (${STATUS_HINT[c.status]})` : ""}`,
    }));
    if (clientId && clientLabel && !list.some((o) => o.value === clientId)) {
      list.unshift({ value: clientId, label: clientLabel });
    }
    return list;
  }, [clients.data, clientId, clientLabel]);

  const cameraOptions = useMemo(
    () => [
      { value: ALL_CAMERAS, label: "Toutes les caméras" },
      ...(cameras.data?.items ?? []).map((c) => ({ value: c.id, label: c.name })),
    ],
    [cameras.data],
  );

  const mutation = useMutation({
    mutationFn: (body: Parameters<typeof consoleApi.createExport>[0]) =>
      consoleApi.createExport(body),
    onSuccess: (result) => onCreated(result.id),
    onError: (e) => setError(errorMessage(e)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!clientId) {
      setError("Choisissez le client.");
      return;
    }
    if (!from || !to) {
      setError("Indiquez la période.");
      return;
    }
    const parsed = adminExportCreateSchema.safeParse({
      clientId,
      cameraId: cameraId === ALL_CAMERAS ? null : cameraId,
      from: dayStart(from),
      to: dayEnd(to),
      reason,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Formulaire invalide.");
      return;
    }
    mutation.mutate(parsed.data);
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={700} size="lg">
          Créer un export
        </Text>
      }
      radius="lg"
      size="lg"
      centered
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <Alert color="blue" variant="light" icon={<IconAlert size={18} />}>
            L'export est validé d'office et l'archive est préparée automatiquement. Elle reste
            téléchargeable {EXPORT_DOWNLOAD_DAYS} jours depuis cette page. Pour un client résilié ou
            dont l'abonnement a expiré, la création n'est possible que pendant sa fenêtre d'export.
          </Alert>

          <Select
            label="Client"
            placeholder="Rechercher un client"
            data={clientOptions}
            value={clientId}
            onChange={(value, option) => {
              setClientId(value);
              setClientLabel(option?.label ?? null);
              setCameraId(ALL_CAMERAS);
            }}
            searchable
            searchValue={search}
            onSearchChange={setSearch}
            nothingFoundMessage={clients.isFetching ? "Recherche…" : "Aucun client trouvé"}
            filter={({ options }) => options}
            required
          />

          <Select
            label="Caméra"
            data={cameraOptions}
            value={cameraId}
            onChange={(value) => setCameraId(value ?? ALL_CAMERAS)}
            disabled={!clientId}
            allowDeselect={false}
          />

          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <TextInput
              type="date"
              label="Du"
              value={from}
              max={today()}
              onChange={(event) => setFrom(event.currentTarget.value)}
              required
            />
            <TextInput
              type="date"
              label="Au"
              value={to}
              min={from || undefined}
              max={today()}
              onChange={(event) => setTo(event.currentTarget.value)}
              required
            />
          </SimpleGrid>
          <Text size="xs" c="#94A3B8" mt={-8}>
            {EXPORT_MAX_PERIOD_DAYS} jours au plus, journées complètes (heure de Douala).
          </Text>

          <Textarea
            label="Motif"
            description="Demande du client, litige, assurance… Le motif est journalisé."
            value={reason}
            onChange={(event) => setReason(event.currentTarget.value)}
            minRows={3}
            maxLength={500}
            required
          />

          {error && (
            <Alert color="red" variant="light" icon={<IconAlert size={18} />}>
              {error}
            </Alert>
          )}

          <Group justify="flex-end" gap="sm">
            <Button variant="default" onClick={onClose} disabled={mutation.isPending}>
              Annuler
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Créer l'export
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

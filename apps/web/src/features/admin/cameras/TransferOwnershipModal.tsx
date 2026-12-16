import {
  Alert,
  Button,
  Checkbox,
  Group,
  List,
  Modal,
  Select,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import {
  OWNERSHIP_TRANSFER_OLD_IMAGES_DAYS,
  type CameraItem,
  type CameraOwnershipTransferResult,
} from "@camera-ftp/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { IconAlert } from "../../../components/ui-icons";
import { errorMessage } from "../../../lib/api-client";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";
import { formatDate, formatDateTime } from "../../../lib/format";

/**
 * Transfert de propriété d'une caméra (CAM-07, cahier des charges §6.4, décision PC-9) :
 * opération dédiée, confirmée explicitement et historisée.
 */
export function TransferOwnershipModal({
  camera,
  onClose,
  onTransferred,
}: {
  camera: CameraItem | null;
  onClose: () => void;
  onTransferred: (result: CameraOwnershipTransferResult) => void;
}) {
  const opened = camera !== null;
  const [toClientId, setToClientId] = useState<string | null>(null);
  const [toClientName, setToClientName] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [note, setNote] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) return;
    setToClientId(null);
    setToClientName(null);
    setSearch("");
    setNote("");
    setConfirmed(false);
    setError(null);
  }, [opened, camera?.id]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Seuls les clients actifs peuvent recevoir une caméra ; recherche côté serveur.
  const clients = useQuery({
    queryKey: ["clients", "transfer-target", debounced],
    queryFn: () =>
      clientsApi.list({ page: 1, limit: 20, status: "ACTIVE", search: debounced || undefined }),
    enabled: opened,
    staleTime: 60_000,
  });

  const history = useQuery({
    queryKey: ["admin", "cameras", camera?.id, "ownership-transfers"],
    queryFn: () => consoleApi.ownershipTransfers(camera!.id),
    enabled: opened,
  });

  const options = useMemo(() => {
    const list = (clients.data?.items ?? [])
      .filter((c) => c.id !== camera?.clientId)
      .map((c) => ({ value: c.id, label: `${c.companyName} · ${c.code}` }));
    if (toClientId && toClientName && !list.some((o) => o.value === toClientId)) {
      list.unshift({ value: toClientId, label: toClientName });
    }
    return list;
  }, [clients.data, camera?.clientId, toClientId, toClientName]);

  const mutation = useMutation({
    mutationFn: () =>
      consoleApi.transferCameraOwnership(camera!.id, {
        toClientId: toClientId!,
        note: note.trim() || undefined,
        confirm: true,
      }),
    onSuccess: (result) => onTransferred(result),
    onError: (e) => setError(errorMessage(e)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!toClientId) {
      setError("Choisissez le nouveau client.");
      return;
    }
    if (!confirmed) {
      setError("Confirmez le transfert.");
      return;
    }
    mutation.mutate();
  }

  const staysSuspended = camera?.status === "SUSPENDED";

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={700} size="lg">
          Transférer la caméra
        </Text>
      }
      radius="lg"
      size="lg"
      centered
    >
      {camera && (
        <form onSubmit={submit} noValidate>
          <Stack gap="md">
            <div>
              <Text size="sm" fw={600}>
                {camera.name}
              </Text>
              <Text size="xs" c="dimmed">
                N° de série {camera.serialNumber} · propriétaire actuel :{" "}
                {camera.clientName ?? "aucun (caméra désassociée)"}
              </Text>
            </div>

            <Select
              label="Nouveau client"
              placeholder="Rechercher un client actif"
              required
              data={options}
              value={toClientId}
              searchable
              searchValue={search}
              onSearchChange={setSearch}
              filter={({ options: all }) => all}
              nothingFoundMessage={clients.isFetching ? "Recherche…" : "Aucun client actif"}
              onChange={(value, option) => {
                setToClientId(value);
                setToClientName(option?.label ?? null);
                setConfirmed(false);
              }}
              data-autofocus
            />

            <Textarea
              label="Motif"
              description="Facultatif ; conservé dans l'historique et le journal d'audit."
              autosize
              minRows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.currentTarget.value)}
            />

            <Alert color="orange" variant="light" icon={<IconAlert />}>
              <List size="sm" spacing={4}>
                <List.Item>
                  Le nouveau client ne verra aucune image reçue avant le transfert.
                </List.Item>
                <List.Item>
                  L'ancien client garde l'accès à ces images pendant{" "}
                  {OWNERSHIP_TRANSFER_OLD_IMAGES_DAYS} jours ; elles sont ensuite supprimées. HOMNET
                  peut les exporter jusque-là.
                </List.Item>
                <List.Item>
                  Le mot de passe FTP de la caméra est régénéré : il faudra le saisir dans la
                  caméra.
                </List.Item>
                <List.Item>
                  {staysSuspended
                    ? "La caméra reste suspendue."
                    : "La caméra repasse « En attente » jusqu'à sa première image chez le nouveau client."}
                </List.Item>
              </List>
            </Alert>

            <Checkbox
              checked={confirmed}
              disabled={!toClientId}
              onChange={(e) => setConfirmed(e.currentTarget.checked)}
              label={
                toClientName
                  ? `Je confirme le transfert de « ${camera.name} » à ${toClientName}.`
                  : "Je confirme le transfert de cette caméra."
              }
            />

            {error && (
              <Text size="sm" c="red" role="alert">
                {error}
              </Text>
            )}

            {history.data && history.data.length > 0 && (
              <div>
                <Text size="xs" c="dimmed" tt="uppercase" fw={600} mb={4}>
                  Transferts précédents
                </Text>
                <Stack gap={4}>
                  {history.data.map((t) => (
                    <Text key={t.id} size="xs" c="dimmed">
                      {formatDateTime(t.transferredAt)} · {t.fromClientName ?? "aucun client"} →{" "}
                      {t.toClientName} · par {t.performedByName} · anciennes images jusqu'au{" "}
                      {formatDate(t.oldImagesDeleteAt)}
                    </Text>
                  ))}
                </Stack>
              </div>
            )}

            <Group justify="flex-end">
              <Button variant="default" onClick={onClose}>
                Annuler
              </Button>
              <Button
                type="submit"
                loading={mutation.isPending}
                disabled={!toClientId || !confirmed}
              >
                Transférer
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}

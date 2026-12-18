import {
  Alert,
  Button,
  Group,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { type ClientDetail, clientUpdateSchema } from "@camera-ftp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { IconAlert } from "../../../components/ui-icons";
import { errorMessage } from "../../../lib/api-client";
import { clientsApi } from "../../../lib/api/identity";

function useClientMutation<T>(
  clientId: string,
  fn: (arg: T) => Promise<unknown>,
  onDone: () => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["client", clientId] }),
        queryClient.invalidateQueries({ queryKey: ["client-activity", clientId] }),
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
      ]);
      onDone();
    },
  });
}

/** Confirmation d'une action sensible avec motif obligatoire (désactivation, résiliation). */
export function ReasonModal({
  opened,
  onClose,
  title,
  warning,
  confirmLabel,
  color = "red",
  onConfirm,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  warning: string;
  confirmLabel: string;
  color?: string;
  onConfirm: (reason: string) => Promise<unknown>;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (opened) {
      setReason("");
      setError(null);
    }
  }, [opened]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setError("Indiquez un motif (3 caractères minimum).");
      return;
    }
    setPending(true);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={700} size="lg">
          {title}
        </Text>
      }
      radius="lg"
      centered
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <Alert color={color === "red" ? "red" : "orange"} variant="light" icon={<IconAlert />}>
            <Text size="sm">{warning}</Text>
          </Alert>
          <Textarea
            label="Motif"
            required
            autosize
            minRows={2}
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
            error={error}
            data-autofocus
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" color={color} loading={pending}>
              {confirmLabel}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function DisableClientModal({
  client,
  opened,
  onClose,
}: {
  client: ClientDetail;
  opened: boolean;
  onClose: () => void;
}) {
  const mutation = useClientMutation(
    client.id,
    (reason: string) => clientsApi.disable(client.id, reason),
    () => undefined,
  );
  return (
    <ReasonModal
      opened={opened}
      onClose={onClose}
      title={`Désactiver ${client.companyName}`}
      warning="Le client est déconnecté immédiatement, ne peut plus se connecter et ses caméras ne transmettent plus d'images. Les données déjà reçues sont conservées."
      confirmLabel="Désactiver le client"
      onConfirm={(reason) => mutation.mutateAsync(reason)}
    />
  );
}

export function TerminateClientModal({
  client,
  opened,
  onClose,
}: {
  client: ClientDetail;
  opened: boolean;
  onClose: () => void;
}) {
  const mutation = useClientMutation(
    client.id,
    (reason: string) => clientsApi.terminate(client.id, reason),
    () => undefined,
  );
  return (
    <ReasonModal
      opened={opened}
      onClose={onClose}
      title="Enregistrer une résiliation"
      color="orange"
      warning="L'accès reste ouvert 30 jours (annulable par le client). Il est ensuite fermé, les caméras sont bloquées et l'export reste possible 30 jours avant suppression."
      confirmLabel="Enregistrer la résiliation"
      onConfirm={(reason) => mutation.mutateAsync(reason)}
    />
  );
}

export function SuspendSubscriptionModal({
  client,
  opened,
  onClose,
}: {
  client: ClientDetail;
  opened: boolean;
  onClose: () => void;
}) {
  const mutation = useClientMutation(
    client.id,
    (reason: string) => clientsApi.suspendSubscription(client.id, reason),
    () => undefined,
  );
  return (
    <ReasonModal
      opened={opened}
      onClose={onClose}
      title="Suspendre l'abonnement"
      color="orange"
      warning="Tant que l'abonnement est suspendu, les images des caméras ne sont plus reçues et aucune vidéo ne peut être générée. Le client garde l'accès aux images déjà reçues et il est informé de la suspension et de son motif."
      confirmLabel="Suspendre l'abonnement"
      onConfirm={(reason) => mutation.mutateAsync(reason)}
    />
  );
}

export function EditClientModal({
  client,
  opened,
  onClose,
}: {
  client: ClientDetail;
  opened: boolean;
  onClose: () => void;
}) {
  const initial = {
    companyName: client.companyName,
    contactName: client.contactName ?? "",
    email: client.email,
    phone: client.phone,
    address: client.address ?? "",
    adminComment: client.adminComment ?? "",
  };
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mutation = useClientMutation(
    client.id,
    (body: Record<string, string | undefined>) => clientsApi.update(client.id, body),
    onClose,
  );

  useEffect(() => {
    if (opened) {
      setForm(initial);
      setErrors({});
      mutation.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const set =
    (key: keyof typeof initial) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = e.currentTarget.value;
      setForm((f) => ({ ...f, [key]: value }));
    };

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = clientUpdateSchema.safeParse(
      Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()])),
    );
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    mutation.mutate(parsed.data);
  }

  const contactChanged =
    form.phone.replace(/\s/g, "") !== client.phone ||
    form.email.trim().toLowerCase() !== client.email;

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={700} size="lg">
          Modifier le client
        </Text>
      }
      size="lg"
      radius="lg"
      centered
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput
              label="Raison sociale"
              required
              value={form.companyName}
              onChange={set("companyName")}
              error={errors.companyName}
            />
            <TextInput
              label="Contact"
              value={form.contactName}
              onChange={set("contactName")}
              error={errors.contactName}
            />
            <TextInput
              label="E-mail"
              required
              value={form.email}
              onChange={set("email")}
              error={errors.email}
            />
            <TextInput
              label="Téléphone WhatsApp"
              required
              value={form.phone}
              onChange={set("phone")}
              error={errors.phone}
            />
          </SimpleGrid>
          <TextInput label="Adresse" value={form.address} onChange={set("address")} />
          <Textarea
            label="Commentaire administratif"
            autosize
            minRows={2}
            value={form.adminComment}
            onChange={set("adminComment")}
          />
          {contactChanged && (
            <Alert color="orange" variant="light" icon={<IconAlert />}>
              <Text size="sm">
                Les coordonnées servent à l'envoi des codes de connexion. L'ancienne adresse e-mail
                du client sera prévenue du changement.
              </Text>
            </Alert>
          )}
          {mutation.error && (
            <Text size="sm" c="red.7" role="alert">
              {errorMessage(mutation.error)}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              Enregistrer
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

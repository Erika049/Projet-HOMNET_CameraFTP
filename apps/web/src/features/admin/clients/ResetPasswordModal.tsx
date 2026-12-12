import {
  Alert,
  Button,
  Checkbox,
  CopyButton,
  Group,
  Modal,
  Paper,
  Radio,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import {
  adminPasswordResetSchema,
  type AdminPasswordResetResult,
  type ClientDetail,
  RESET_REASONS,
  type ResetMethod,
} from "@camera-ftp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
  IconAlert,
  IconCheckCircle,
  IconCopy,
  IconLock,
  IconRefresh,
} from "../../../components/ui-icons";
import { errorMessage } from "../../../lib/api-client";
import { clientsApi } from "../../../lib/api/identity";
import { formatDateTime, formatPhone } from "../../../lib/identity-format";

/**
 * Réinitialisation du mot de passe par HOMNET (maquettes 12 et 13), 3e niveau de récupération :
 * à utiliser lorsque le client ne peut plus recevoir ses codes.
 */
export function ResetPasswordModal({
  client,
  opened,
  onClose,
}: {
  client: ClientDetail;
  opened: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<ResetMethod>("LINK");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<AdminPasswordResetResult | null>(null);

  const reset = useMutation({
    mutationFn: (body: Parameters<typeof clientsApi.resetPassword>[1]) =>
      clientsApi.resetPassword(client.id, body),
    onSuccess: (r) => {
      setResult(r);
      void queryClient.invalidateQueries({ queryKey: ["client", client.id] });
    },
  });

  function close() {
    setResult(null);
    setPhone("");
    setEmail("");
    setReason(null);
    setVerified(false);
    setErrors({});
    reset.reset();
    onClose();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = adminPasswordResetSchema.safeParse({
      method,
      reason: reason ?? undefined,
      identityVerified: verified,
      newPhone: phone.trim() || undefined,
      newEmail:
        email.trim() && email.trim().toLowerCase() !== client.email ? email.trim() : undefined,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      if (next.reason) next.reason = "Choisissez un motif.";
      setErrors(next);
      return;
    }
    setErrors({});
    reset.mutate(parsed.data);
  }

  return (
    <Modal
      opened={opened}
      onClose={close}
      size="lg"
      radius="lg"
      centered
      title={<ModalTitle result={result} />}
    >
      {result ? (
        <ResetResult result={result} onResend={() => setResult(null)} onClose={close} />
      ) : (
        <form onSubmit={submit} noValidate>
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              Compte{" "}
              <Text span ff="monospace" fw={600} c="dark">
                {client.login}
              </Text>{" "}
              · {client.companyName}. À utiliser lorsque le client ne peut plus recevoir ses codes.
            </Text>
            <Radio.Group
              label="Méthode"
              value={method}
              onChange={(v) => setMethod(v as ResetMethod)}
            >
              <Stack gap="xs" mt={6}>
                <MethodCard
                  value="LINK"
                  current={method}
                  title="Envoyer un lien de réinitialisation"
                  text="Lien à usage unique, valable 30 minutes, envoyé aux coordonnées ci-dessous"
                />
                <MethodCard
                  value="TEMPORARY_PASSWORD"
                  current={method}
                  title="Générer un mot de passe temporaire"
                  text="Affiché une seule fois ; le client devra le changer à sa prochaine connexion"
                />
              </Stack>
            </Radio.Group>
            <SimpleGrid cols={{ base: 1, sm: 2 }}>
              <TextInput
                label="Nouveau numéro WhatsApp"
                placeholder={formatPhone(client.phone)}
                description="Remplace l'ancien numéro"
                inputWrapperOrder={["label", "input", "description", "error"]}
                value={phone}
                onChange={(e) => setPhone(e.currentTarget.value)}
                error={errors.newPhone}
              />
              <TextInput
                label="E-mail"
                placeholder={client.email}
                value={email}
                onChange={(e) => setEmail(e.currentTarget.value)}
                error={errors.newEmail}
              />
            </SimpleGrid>
            <Select
              label="Motif"
              required
              placeholder="Choisir un motif"
              data={[...RESET_REASONS]}
              value={reason}
              onChange={setReason}
              error={errors.reason}
            />
            <Checkbox
              checked={verified}
              onChange={(e) => setVerified(e.currentTarget.checked)}
              label="J'ai vérifié l'identité du client (appel au numéro du contrat ou présentation d'une pièce d'identité)"
              error={errors.identityVerified}
            />
            <Alert
              color="orange"
              variant="light"
              icon={<IconAlert />}
              title="Effets de la réinitialisation"
            >
              <Text size="sm">
                L'ancien mot de passe est désactivé, toutes les sessions du client sont fermées et
                l'action est inscrite au journal d'audit.
              </Text>
            </Alert>
            {reset.error && (
              <Text size="sm" c="red.7" role="alert">
                {errorMessage(reset.error)}
              </Text>
            )}
            <Group justify="flex-end">
              <Button variant="default" onClick={close}>
                Annuler
              </Button>
              <Button type="submit" leftSection={<IconLock size={16} />} loading={reset.isPending}>
                Réinitialiser
              </Button>
            </Group>
          </Stack>
        </form>
      )}
    </Modal>
  );
}

function ModalTitle({ result }: { result: AdminPasswordResetResult | null }) {
  if (!result)
    return (
      <Text fw={700} size="lg">
        Réinitialiser le mot de passe
      </Text>
    );
  return (
    <Group gap={8}>
      <IconCheckCircle size={22} color="var(--mantine-color-teal-7)" />
      <Text fw={700} size="lg">
        {result.method === "LINK"
          ? "Lien de réinitialisation envoyé"
          : "Mot de passe temporaire créé"}
      </Text>
    </Group>
  );
}

function MethodCard({
  value,
  current,
  title,
  text,
}: {
  value: ResetMethod;
  current: ResetMethod;
  title: string;
  text: string;
}) {
  const active = value === current;
  return (
    <Paper
      withBorder
      radius="md"
      p="sm"
      style={{
        borderColor: active ? "var(--mantine-color-homnet-6)" : undefined,
        background: active ? "var(--mantine-color-homnet-0)" : undefined,
      }}
    >
      <Radio
        value={value}
        label={
          <Text size="sm" fw={600}>
            {title}
          </Text>
        }
        description={text}
      />
    </Paper>
  );
}

function ResetResult({
  result,
  onResend,
  onClose,
}: {
  result: AdminPasswordResetResult;
  onResend: () => void;
  onClose: () => void;
}) {
  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        {result.method === "LINK"
          ? "Le client peut choisir un nouveau mot de passe avec le lien reçu. Il reste valable 30 minutes et ne fonctionne qu'une fois."
          : "Communiquez ce mot de passe au client par un canal sûr. Il devra le changer à sa première connexion."}
      </Text>
      <Paper withBorder radius="md" p="md" bg="gray.0">
        <Stack gap={8}>
          <Row label="Compte" value={result.login} mono />
          {result.sentByWhatsApp && (
            <Row label="Envoyé par WhatsApp" value={formatPhone(result.sentByWhatsApp)} />
          )}
          {result.sentByEmail && <Row label="Copie par e-mail" value={result.sentByEmail} />}
          {result.expiresAt && (
            <Row label="Expire le" value={formatDateTime(result.expiresAt).replace(" ", " à ")} />
          )}
          <Row
            label="Sessions fermées"
            value={`${result.sessionsClosed} appareil${result.sessionsClosed > 1 ? "s" : ""}`}
          />
          <Row label="Référence journal" value={result.auditReference} mono />
        </Stack>
      </Paper>
      {result.temporaryPassword && (
        <div>
          <Text size="sm" fw={600} mb={6}>
            Mot de passe temporaire
          </Text>
          <Paper withBorder radius="md" p="sm" style={{ borderStyle: "dashed" }}>
            <Group justify="space-between">
              <Text ff="monospace" fw={700} size="lg">
                {result.temporaryPassword}
              </Text>
              <CopyButton value={result.temporaryPassword}>
                {({ copied, copy }) => (
                  <Button
                    variant="default"
                    size="xs"
                    leftSection={<IconCopy size={14} />}
                    onClick={copy}
                  >
                    {copied ? "Copié" : "Copier"}
                  </Button>
                )}
              </CopyButton>
            </Group>
          </Paper>
          <Text size="xs" c="dimmed" mt={6}>
            Affiché une seule fois. Le client devra le changer à sa première connexion.
          </Text>
        </div>
      )}
      <Group justify="flex-end">
        {result.method === "LINK" && (
          <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={onResend}>
            Renvoyer le lien
          </Button>
        )}
        <Button onClick={onClose}>Terminé</Button>
      </Group>
    </Stack>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <Group justify="space-between" wrap="nowrap">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} ff={mono ? "monospace" : undefined} ta="right">
        {value}
      </Text>
    </Group>
  );
}

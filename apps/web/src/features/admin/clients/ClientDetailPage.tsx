import {
  Alert,
  Anchor,
  Breadcrumbs,
  Button,
  Grid,
  Group,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { auditActionLabel, type ClientDetail } from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { IconFile, IconLock, IconShield, IconX } from "../../../components/ui-icons";
import { ClientStatusBadge } from "../../../components/StatusBadge";
import { errorMessage } from "../../../lib/api-client";
import { clientsApi } from "../../../lib/api/identity";
import { formatDate, formatDateTime, formatPhone, formatShort } from "../../../lib/identity-format";
import { can, useSession } from "../../../lib/session";
import { DisableClientModal, EditClientModal, TerminateClientModal } from "./ClientActionModals";
import { ResetPasswordModal } from "./ResetPasswordModal";
import { SubscriptionPanel } from "./SubscriptionPanel";
import { POLL_IDLE_MS } from "../../../lib/polling";

type ModalName = "edit" | "disable" | "reset" | "terminate" | null;

/** Fiche client (maquette « BTP Ndjock ») : informations, accès et sécurité, activité, cycle de vie. */
export function ClientDetailPage() {
  const { id = "" } = useParams();
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [modal, setModal] = useState<ModalName>(null);
  // Statut, abonnement et activité peuvent changer côté serveur (tâches planifiées, autre agent).
  const client = useQuery({
    queryKey: ["client", id],
    queryFn: () => clientsApi.get(id),
    refetchInterval: POLL_IDLE_MS,
  });
  const activity = useQuery({
    queryKey: ["client-activity", id],
    queryFn: () => clientsApi.activity(id),
    refetchInterval: POLL_IDLE_MS,
    enabled: can(user, "audit.read"),
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["client", id] }),
      queryClient.invalidateQueries({ queryKey: ["client-activity", id] }),
      queryClient.invalidateQueries({ queryKey: ["clients"] }),
    ]);
  const reactivate = useMutation({
    mutationFn: () => clientsApi.reactivate(id),
    onSuccess: refresh,
  });
  const cancelTermination = useMutation({
    mutationFn: () => clientsApi.cancelTermination(id),
    onSuccess: refresh,
  });
  const resendActivation = useMutation({
    mutationFn: () => clientsApi.resendActivation(id),
    onSuccess: refresh,
  });

  if (client.isLoading) return <Loader />;
  if (client.error || !client.data) {
    return (
      <Alert color="red" variant="light">
        {errorMessage(client.error)}
      </Alert>
    );
  }
  const c = client.data;
  const actionError = reactivate.error ?? cancelTermination.error ?? resendActivation.error;

  return (
    <Stack gap="lg">
      <div>
        <Breadcrumbs separator="›" fz="xs" mb={6}>
          <Anchor component={Link} to="/admin/clients" size="xs" c="dimmed">
            Clients
          </Anchor>
          <Text size="xs" c="dimmed">
            {c.companyName}
          </Text>
        </Breadcrumbs>
        <Group justify="space-between" align="flex-start">
          <div>
            <Title order={1} fz={26}>
              {c.companyName}
            </Title>
            <Group gap={8} mt={4}>
              <ClientStatusBadge status={c.status} accessEndsAt={c.accessEndsAt} />
              <Text size="sm" c="dimmed">
                {c.code} · client depuis le {formatDate(c.createdAt)}
              </Text>
            </Group>
          </div>
          <Group gap="sm">
            {can(user, "clients.update") && c.status !== "TERMINATED" && (
              <Button
                variant="default"
                leftSection={<IconFile size={16} />}
                onClick={() => setModal("edit")}
              >
                Modifier
              </Button>
            )}
            {can(user, "clients.disable") &&
              (c.status === "ACTIVE" || c.status === "TERMINATING") && (
                <Button variant="outline" color="red" onClick={() => setModal("disable")}>
                  Désactiver le client
                </Button>
              )}
            {can(user, "clients.disable") && c.status === "DEACTIVATED" && (
              <Button
                color="teal"
                loading={reactivate.isPending}
                onClick={() => reactivate.mutate()}
              >
                Réactiver le client
              </Button>
            )}
          </Group>
        </Group>
      </div>

      {actionError && (
        <Alert color="red" variant="light">
          {errorMessage(actionError)}
        </Alert>
      )}
      {reactivate.data?.warnings.map((w) => (
        <Alert key={w} color="orange" variant="light">
          {w}
        </Alert>
      ))}
      <LifecycleBanner client={c} />

      <Grid gap="lg">
        <Grid.Col span={{ base: 12, md: 7 }}>
          <Stack gap="lg">
            <Card title="Informations">
              <Info label="Code client" value={c.code} mono />
              <Info label="Contact" value={c.contactName ?? "-"} />
              <Info label="E-mail" value={c.email} />
              <Info label="Téléphone WhatsApp" value={formatPhone(c.phone)} />
              <Info label="Adresse" value={c.address ?? "-"} />
              <Info label="Espace de stockage" value={c.storagePrefix} mono />
              <Info label="Client depuis" value={formatDate(c.createdAt)} />
              {c.adminComment && <Info label="Commentaire" value={c.adminComment} />}
            </Card>
            <SubscriptionPanel client={c} canManage={can(user, "clients.update")} />
            <Card title="Caméras">
              <Text size="sm" c="dimmed">
                La liste des caméras du client s'affichera ici (module Caméras).
              </Text>
            </Card>
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, md: 5 }}>
          <Stack gap="lg">
            <Card
              title="Accès et sécurité"
              icon={<IconShield size={18} color="var(--mantine-color-homnet-6)" />}
            >
              {c.account ? (
                <>
                  <Info label="Identifiant" value={c.account.login} mono />
                  <Info
                    label="Dernière connexion"
                    value={c.account.lastLoginAt ? formatDateTime(c.account.lastLoginAt) : "Jamais"}
                  />
                  <Info
                    label="Vérification en 2 étapes"
                    value={c.account.otpChannel === "SMS" ? "SMS" : "WhatsApp"}
                  />
                  <Info
                    label="Échecs de connexion (24 h)"
                    value={String(c.account.failedLogins24h)}
                    danger={c.account.failedLogins24h >= 3}
                  />
                  <Info
                    label="Mot de passe modifié le"
                    value={
                      c.account.passwordChangedAt ? formatDate(c.account.passwordChangedAt) : "-"
                    }
                  />
                  {c.account.mustChangePassword && (
                    <Info label="Mot de passe" value="Temporaire, à changer" danger />
                  )}
                  {c.account.activationPending && (
                    <Info label="Activation" value="En attente" danger />
                  )}
                  <Stack gap="xs" mt="sm">
                    {c.account.activationPending &&
                      can(user, "clients.update") &&
                      c.status === "ACTIVE" && (
                        <Button
                          variant="default"
                          loading={resendActivation.isPending}
                          onClick={() => resendActivation.mutate()}
                        >
                          {resendActivation.isSuccess
                            ? "Lien d'activation renvoyé"
                            : "Renvoyer le lien d'activation"}
                        </Button>
                      )}
                    {can(user, "clients.reset_credentials") &&
                      (c.status === "ACTIVE" || c.status === "TERMINATING") && (
                        <Button
                          variant="default"
                          leftSection={<IconLock size={16} />}
                          onClick={() => setModal("reset")}
                        >
                          Réinitialiser le mot de passe
                        </Button>
                      )}
                    {can(user, "clients.disable") &&
                      (c.status === "ACTIVE" || c.status === "TERMINATING") && (
                        <Button
                          variant="outline"
                          color="red"
                          leftSection={<IconX size={16} />}
                          onClick={() => setModal("disable")}
                        >
                          Bloquer l'accès
                        </Button>
                      )}
                  </Stack>
                </>
              ) : (
                <Text size="sm" c="dimmed">
                  Aucun compte de connexion.
                </Text>
              )}
            </Card>

            {can(user, "audit.read") && (
              <Card
                title="Activité récente"
                action={
                  <Anchor
                    component={Link}
                    to={`/admin/journal?clientId=${c.id}`}
                    size="sm"
                    fw={600}
                  >
                    Journal
                  </Anchor>
                }
              >
                {activity.data?.length ? (
                  activity.data.map((e) => (
                    <Group
                      key={e.id}
                      gap="md"
                      wrap="nowrap"
                      align="flex-start"
                      py={6}
                      style={{ borderBottom: "1px solid var(--mantine-color-gray-1)" }}
                    >
                      <Text size="xs" c="dimmed" w={70} style={{ flexShrink: 0 }}>
                        {formatShort(e.occurredAt)}
                      </Text>
                      <Text size="sm">
                        {auditActionLabel(e.action)}
                        {e.result === "FAILURE" && (
                          <Text span c="red.7" size="xs">
                            {" "}
                            (échec)
                          </Text>
                        )}
                      </Text>
                    </Group>
                  ))
                ) : (
                  <Text size="sm" c="dimmed">
                    Aucune activité.
                  </Text>
                )}
              </Card>
            )}

            {can(user, "clients.terminate") && (
              <Card title="Résiliation">
                {c.status === "ACTIVE" && (
                  <>
                    <Text size="sm" c="dimmed">
                      Accès maintenu 30 jours, puis fermeture et export possible pendant 30 jours.
                    </Text>
                    <Button
                      variant="default"
                      color="orange"
                      mt="xs"
                      onClick={() => setModal("terminate")}
                    >
                      Enregistrer une résiliation
                    </Button>
                  </>
                )}
                {c.status === "TERMINATING" && (
                  <>
                    <Info label="Demandée le" value={formatDate(c.terminationRequestedAt)} />
                    <Info label="Accès jusqu'au" value={formatDate(c.accessEndsAt)} />
                    <Info label="Export jusqu'au" value={formatDate(c.exportEndsAt)} />
                    {c.terminationReason && <Info label="Motif" value={c.terminationReason} />}
                    <Button
                      variant="default"
                      mt="xs"
                      loading={cancelTermination.isPending}
                      onClick={() => cancelTermination.mutate()}
                    >
                      Annuler la résiliation
                    </Button>
                  </>
                )}
                {c.status === "TERMINATED" && (
                  <>
                    <Info label="Accès fermé le" value={formatDate(c.terminatedAt)} />
                    <Info label="Export possible jusqu'au" value={formatDate(c.exportEndsAt)} />
                  </>
                )}
                {c.status === "DEACTIVATED" && (
                  <Text size="sm" c="dimmed">
                    Réactivez le client pour enregistrer une résiliation.
                  </Text>
                )}
              </Card>
            )}
          </Stack>
        </Grid.Col>
      </Grid>

      <EditClientModal client={c} opened={modal === "edit"} onClose={() => setModal(null)} />
      <DisableClientModal client={c} opened={modal === "disable"} onClose={() => setModal(null)} />
      <TerminateClientModal
        client={c}
        opened={modal === "terminate"}
        onClose={() => setModal(null)}
      />
      <ResetPasswordModal client={c} opened={modal === "reset"} onClose={() => setModal(null)} />
    </Stack>
  );
}

function LifecycleBanner({ client: c }: { client: ClientDetail }) {
  if (c.status === "DEACTIVATED") {
    return (
      <Alert color="gray" variant="light" title={`Client désactivé le ${formatDate(c.disabledAt)}`}>
        <Text size="sm">
          Portail et transferts bloqués, données conservées.
          {c.disabledReason ? ` Motif : ${c.disabledReason}.` : ""}
        </Text>
      </Alert>
    );
  }
  if (c.status === "TERMINATING") {
    return (
      <Alert
        color="orange"
        variant="light"
        title={`Résiliation en cours : accès jusqu'au ${formatDate(c.accessEndsAt)}`}
      >
        <Text size="sm">Le client peut encore annuler la résiliation depuis son espace.</Text>
      </Alert>
    );
  }
  if (c.status === "TERMINATED") {
    return (
      <Alert color="red" variant="light" title="Client résilié">
        <Text size="sm">
          Accès fermé. Export possible sur demande jusqu'au {formatDate(c.exportEndsAt)}, puis
          suppression définitive.
        </Text>
      </Alert>
    );
  }
  return null;
}

function Card({
  title,
  icon,
  action,
  children,
}: {
  title: string;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Paper withBorder radius="md" p="lg">
      <Group justify="space-between" mb="md">
        <Text fw={700}>{title}</Text>
        {icon ?? action}
      </Group>
      <Stack gap={8}>{children}</Stack>
    </Paper>
  );
}

function Info({
  label,
  value,
  mono,
  danger,
}: {
  label: string;
  value: string;
  mono?: boolean;
  danger?: boolean;
}) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="md">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text
        size="sm"
        fw={600}
        ff={mono ? "monospace" : undefined}
        c={danger ? "orange.8" : undefined}
        ta="right"
        style={{ wordBreak: "break-word" }}
      >
        {value}
      </Text>
    </Group>
  );
}

import { Alert, Button, Group, Loader, Paper, Stack, Text, Title } from "@mantine/core";
import { CLIENT_STATUS_LABELS } from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { errorMessage } from "../../lib/api-client";
import { accountApi } from "../../lib/api/identity";
import { formatDate } from "../../lib/identity-format";
import { ReasonModal } from "../admin/clients/ClientActionModals";

/** Mon compte (portail client) : sécurité et résiliation en libre-service (ABO-04). */
export function AccountPage() {
  const queryClient = useQueryClient();
  const [terminating, setTerminating] = useState(false);
  const account = useQuery({ queryKey: ["account"], queryFn: accountApi.get });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["account"] });
  const cancel = useMutation({ mutationFn: accountApi.cancelTermination, onSuccess: refresh });

  if (account.isLoading) return <Loader />;
  const a = account.data;
  if (!a) return <Alert color="red">{errorMessage(account.error)}</Alert>;

  return (
    <Stack gap="lg" maw={720}>
      <div>
        <Title order={1} fz={26}>
          Mon compte
        </Title>
        <Text size="sm" c="dimmed">
          {a.companyName} · identifiant <b>{a.login}</b>
        </Text>
      </div>

      <Paper withBorder radius="md" p="lg">
        <Text fw={700} mb="sm">
          Sécurité
        </Text>
        <Text size="sm" c="dimmed" mb="md">
          Chaque connexion est confirmée par un code envoyé sur WhatsApp (ou par SMS en secours).
        </Text>
        <Button component={Link} to="/changement-mot-de-passe" variant="default">
          Changer mon mot de passe
        </Button>
      </Paper>

      <Paper withBorder radius="md" p="lg">
        <Group justify="space-between" mb="sm">
          <Text fw={700}>Résiliation</Text>
          <Text size="sm" c="dimmed">
            État : {CLIENT_STATUS_LABELS[a.status]}
          </Text>
        </Group>
        {a.status === "TERMINATING" ? (
          <Stack gap="sm">
            <Alert
              color="orange"
              variant="light"
              title={`Votre accès reste ouvert jusqu'au ${formatDate(a.accessEndsAt)}`}
            >
              <Text size="sm">
                Ensuite, vos caméras ne transmettront plus d'images et vous ne pourrez plus vous
                connecter. Vos images seront conservées 30 jours de plus : contactez HOMNET pour en
                demander l'export.
              </Text>
            </Alert>
            {a.canCancelTermination && (
              <Button w="fit-content" loading={cancel.isPending} onClick={() => cancel.mutate()}>
                Annuler la résiliation
              </Button>
            )}
            {cancel.error && (
              <Text size="sm" c="red.7">
                {errorMessage(cancel.error)}
              </Text>
            )}
          </Stack>
        ) : (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              Votre accès reste ouvert 30 jours après la demande, et vous pouvez annuler pendant ce
              délai.
            </Text>
            <Button
              w="fit-content"
              variant="outline"
              color="red"
              onClick={() => setTerminating(true)}
            >
              Résilier mon abonnement
            </Button>
          </Stack>
        )}
      </Paper>

      <ReasonModal
        opened={terminating}
        onClose={() => setTerminating(false)}
        title="Résilier mon abonnement"
        color="orange"
        warning="Votre accès reste ouvert 30 jours, pendant lesquels vous pouvez annuler. Il est ensuite fermé et vos images sont supprimées 30 jours plus tard."
        confirmLabel="Confirmer la résiliation"
        onConfirm={async (reason) => {
          await accountApi.terminate(reason);
          await refresh();
        }}
      />
    </Stack>
  );
}

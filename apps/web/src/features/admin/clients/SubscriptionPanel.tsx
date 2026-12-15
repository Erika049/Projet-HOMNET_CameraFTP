import { Alert, Button, Group, Modal, Paper, Stack, Text, Textarea } from "@mantine/core";
import {
  type ClientDetail,
  type ClientSubscription,
  type PlanSummary,
  SUBSCRIPTION_EVENT_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
} from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StatusPill, type StatusPillTone } from "../../../components/StatusPill";
import { errorMessage } from "../../../lib/api-client";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";
import { formatDate } from "../../../lib/identity-format";
import { PlanSelect } from "./PlanSelect";

type Mode = "assign" | "renew" | "change";

/** Statut affiché : un abonnement « actif » dont l'échéance est passée est présenté comme échu. */
function statusOf(sub: ClientSubscription): { label: string; tone: StatusPillTone } {
  if (sub.ended && sub.status === "ACTIVE") return { label: "Échu", tone: "warning" };
  const tones: Record<ClientSubscription["status"], StatusPillTone> = {
    ACTIVE: "visible",
    GRACE_PERIOD: "warning",
    EXPIRED: "danger",
    SUSPENDED: "masked",
    TERMINATED: "masked",
  };
  return { label: SUBSCRIPTION_STATUS_LABELS[sub.status], tone: tones[sub.status] };
}

/**
 * Bloc « Abonnement » de la fiche client (§13.2, §13.3) : offre et période en cours,
 * historique, et pour les profils autorisés : attribuer, renouveler ou changer d'offre.
 */
export function SubscriptionPanel({
  client,
  canManage,
}: {
  client: ClientDetail;
  canManage: boolean;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const sub = client.subscription;
  const editable = canManage && (client.status === "ACTIVE" || client.status === "DEACTIVATED");

  return (
    <Paper withBorder radius="md" p="lg">
      <Group justify="space-between" mb="md">
        <Text fw={700}>Abonnement</Text>
        {sub && <StatusPill tone={statusOf(sub).tone}>{statusOf(sub).label}</StatusPill>}
      </Group>

      {sub ? (
        <Stack gap={8}>
          <Row label="Offre" value={sub.planName} />
          <Row label="Début de la période" value={formatDate(sub.startsAt)} />
          <Row
            label="Échéance"
            value={sub.endsAt ? formatDate(sub.endsAt) : "Sans échéance"}
            warn={sub.ended}
          />
          {sub.ended && (
            <Text size="xs" c="orange.8">
              L'échéance est passée : renouvelez l'abonnement, avec la même offre ou une autre.
            </Text>
          )}
          {editable && (
            <Group gap="sm" mt="xs">
              {(sub.ended || sub.endsAt !== null) && (
                <Button variant="default" onClick={() => setMode("renew")}>
                  Renouveler
                </Button>
              )}
              {!sub.ended && (
                <Button variant="default" onClick={() => setMode("change")}>
                  Changer d'offre
                </Button>
              )}
            </Group>
          )}
          <History subscription={sub} />
        </Stack>
      ) : (
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            Aucune offre n'est attribuée à ce client.
          </Text>
          {editable && (
            <Button variant="default" onClick={() => setMode("assign")} w="fit-content">
              Attribuer une offre
            </Button>
          )}
        </Stack>
      )}

      {mode && <SubscriptionModal client={client} mode={mode} onClose={() => setMode(null)} />}
    </Paper>
  );
}

function History({ subscription }: { subscription: ClientSubscription }) {
  if (!subscription.history.length) return null;
  return (
    <Stack gap={0} mt="md">
      <Text size="xs" fw={600} tt="uppercase" c="dimmed" mb={6} style={{ letterSpacing: 0.5 }}>
        Historique
      </Text>
      {subscription.history.map((h) => (
        <Group
          key={h.id}
          gap="md"
          wrap="nowrap"
          align="flex-start"
          py={6}
          style={{ borderTop: "1px solid var(--mantine-color-gray-1)" }}
        >
          <Text size="xs" c="dimmed" w={78} style={{ flexShrink: 0 }}>
            {formatDate(h.effectiveAt)}
          </Text>
          <div>
            <Text size="sm">
              {SUBSCRIPTION_EVENT_LABELS[h.kind]} ·{" "}
              {h.kind === "CHANGED" ? `${h.fromPlanName} → ${h.toPlanName}` : h.toPlanName}
            </Text>
            {(h.reason || h.changedBy) && (
              <Text size="xs" c="dimmed">
                {[h.reason, h.changedBy && `par ${h.changedBy}`].filter(Boolean).join(" · ")}
              </Text>
            )}
          </div>
        </Group>
      ))}
    </Stack>
  );
}

const TITLES: Record<Mode, string> = {
  assign: "Attribuer une offre",
  renew: "Renouveler l'abonnement",
  change: "Changer d'offre",
};

function SubscriptionModal({
  client,
  mode,
  onClose,
}: {
  client: ClientDetail;
  mode: Mode;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const sub = client.subscription;
  const beforeEnd = mode === "renew" && sub !== null && !sub.ended;
  const [planId, setPlanId] = useState<string | null>(
    mode === "renew" ? (sub?.planId ?? null) : null,
  );
  const [reason, setReason] = useState("");
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: consoleApi.plans });

  const save = useMutation({
    mutationFn: () => {
      const id = client.id;
      if (mode === "assign") return clientsApi.assignSubscription(id, { planId: planId ?? "" });
      if (mode === "renew") return clientsApi.renewSubscription(id, { planId: planId ?? "" });
      return clientsApi.changeSubscription(id, { planId: planId ?? "", reason: reason.trim() });
    },
    onSuccess: async (detail) => {
      queryClient.setQueryData(["client", client.id], detail);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["client-activity", client.id] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "plans"] }),
      ]);
      onClose();
    },
  });

  const current = plans.data?.find((p) => p.id === sub?.planId);
  const target = plans.data?.find((p) => p.id === planId);
  const downgrade = mode === "change" && current && target ? downgradeNotes(current, target) : [];
  const valid = !!planId && (mode !== "change" || reason.trim().length >= 3);

  return (
    <Modal
      opened
      onClose={onClose}
      title={
        <Text fw={700} size="lg">
          {TITLES[mode]}
        </Text>
      }
      centered
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {mode === "assign" &&
            "L'abonnement démarre aujourd'hui, pour la durée de l'offre choisie."}
          {beforeEnd &&
            `L'offre ${sub?.planName} est prolongée d'une période, à partir de l'échéance du ${formatDate(sub?.endsAt)}. Pour changer d'offre dès maintenant, utilisez « Changer d'offre ».`}
          {mode === "renew" &&
            !beforeEnd &&
            "L'échéance est passée : une nouvelle période démarre aujourd'hui, avec la même offre ou une autre."}
          {mode === "change" &&
            `Effet immédiat : les droits de la nouvelle offre s'appliquent tout de suite. L'échéance du ${sub?.endsAt ? formatDate(sub.endsAt) : "contrat"} est conservée.`}
        </Text>

        <PlanSelect
          label="Offre"
          required
          value={planId}
          onChange={setPlanId}
          keepPlanId={mode === "renew" ? sub?.planId : undefined}
          excludePlanId={mode === "change" ? sub?.planId : undefined}
          disabled={beforeEnd}
        />

        {mode === "change" && (
          <Textarea
            label="Motif"
            required
            placeholder="Ex. demande du client du 15/12, montée en gamme"
            autosize
            minRows={2}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
          />
        )}

        {downgrade.length > 0 && (
          <Alert color="orange" variant="light" title="Baisse de gamme">
            <Stack gap={4}>
              {downgrade.map((d) => (
                <Text key={d} size="sm">
                  {d}
                </Text>
              ))}
              <Text size="sm">
                Le client est informé du changement par e-mail et dans son espace.
              </Text>
            </Stack>
          </Alert>
        )}

        {save.error && (
          <Alert color="red" variant="light">
            {errorMessage(save.error)}
          </Alert>
        )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={save.isPending}>
            Annuler
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!valid}>
            {mode === "assign" ? "Attribuer" : mode === "renew" ? "Renouveler" : "Changer d'offre"}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Conséquences d'une baisse de gamme à présenter avant validation (§13.3). */
function downgradeNotes(from: PlanSummary, to: PlanSummary): string[] {
  const notes: string[] = [];
  const before = from.retentionDays + from.extendedRetentionDays;
  const after = to.retentionDays + to.extendedRetentionDays;
  if (after < before) {
    notes.push(`La durée de conservation des images passe de ${before} à ${after} jours.`);
  }
  if (to.maxCameras !== null && (from.maxCameras === null || to.maxCameras < from.maxCameras)) {
    notes.push(`Nombre de caméras limité à ${to.maxCameras}.`);
  }
  return notes;
}

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="md">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} c={warn ? "orange.8" : undefined} ta="right">
        {value}
      </Text>
    </Group>
  );
}

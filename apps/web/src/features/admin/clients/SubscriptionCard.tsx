import {
  Alert,
  Button,
  Group,
  Loader,
  Modal,
  Select,
  Stack,
  Text,
  Textarea,
} from "@mantine/core";
import {
  SUBSCRIPTION_STATUS_LABELS,
  type ClientSubscription,
  type PlanSummary,
  type SubscriptionStatus,
} from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { StatusPill, type StatusPillTone } from "../../../components/StatusPill";
import { errorMessage } from "../../../lib/api-client";
import { consoleApi } from "../../../lib/api/console";
import { formatDate, formatDateTime } from "../../../lib/identity-format";
import { ReasonModal } from "./ClientActionModals";

const STATUS_TONES: Record<SubscriptionStatus, StatusPillTone> = {
  ACTIVE: "visible",
  GRACE_PERIOD: "warning",
  EXPIRED: "masked",
  SUSPENDED: "danger",
  TERMINATED: "danger",
};

type CardProps = {
  clientId: string;
  canManage: boolean;
};

/**
 * Carte « Abonnement » de la fiche client (ABO-02, §13.2-13.3) : offre souscrite,
 * statut, dates et historique des changements, actions de gestion.
 */
export function SubscriptionCard({ clientId, canManage }: CardProps) {
  const queryClient = useQueryClient();
  const [modal, setModal] = useState<"assign" | "change" | "suspend" | "reactivate" | null>(
    null,
  );

  const subscription = useQuery({
    queryKey: ["client-subscription", clientId],
    queryFn: () => consoleApi.clientSubscription(clientId),
  });
  const plans = useQuery({
    queryKey: ["plans"],
    queryFn: () => consoleApi.plans(),
    enabled: canManage,
  });

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["client-subscription", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["client", clientId] }),
      queryClient.invalidateQueries({ queryKey: ["clients"] }),
    ]);

  const suspend = useMutation({
    mutationFn: (reason: string) =>
      consoleApi.suspendSubscription(subscription.data!.id, { reason }),
    onSuccess: refresh,
  });
  const reactivate = useMutation({
    mutationFn: (reason: string) =>
      consoleApi.reactivateSubscription(subscription.data!.id, { reason }),
    onSuccess: refresh,
  });

  if (subscription.isLoading) return <Loader size="sm" />;
  if (subscription.error) {
    return (
      <Alert color="red" variant="light">
        {errorMessage(subscription.error)}
      </Alert>
    );
  }

  const sub = subscription.data;
  const open =
    sub && ["ACTIVE", "GRACE_PERIOD", "SUSPENDED"].includes(sub.status) ? sub : null;

  return (
    <>
      <Stack gap={8}>
        {sub ? (
          <>
            <Group justify="space-between" wrap="nowrap">
              <Text size="sm" fw={700}>
                {sub.plan.name}
              </Text>
              <StatusPill tone={STATUS_TONES[sub.status]}>
                {SUBSCRIPTION_STATUS_LABELS[sub.status]}
              </StatusPill>
            </Group>
            <Info label="Début" value={formatDate(sub.startsAt)} />
            <Info
              label="Fin"
              value={sub.endsAt ? formatDate(sub.endsAt) : "Sans échéance"}
            />
            {sub.graceEndsAt && (
              <Info label="Grâce jusqu'au" value={formatDate(sub.graceEndsAt)} />
            )}
            {sub.terminatedAt && (
              <Info label="Résilié le" value={formatDate(sub.terminatedAt)} />
            )}
            {sub.changes.length > 0 && (
              <Stack gap={4} mt={4}>
                <Text size="xs" c="dimmed">
                  Historique des offres
                </Text>
                {sub.changes.slice(0, 5).map((c) => (
                  <Text key={c.id} size="xs" c="dimmed">
                    {formatDate(c.effectiveAt)} · {c.fromPlanName ?? "—"} → {c.toPlanName}
                    {c.reason ? ` (${c.reason})` : ""}
                  </Text>
                ))}
              </Stack>
            )}
          </>
        ) : (
          <Text size="sm" c="dimmed">
            Aucun abonnement : le client bénéficie de l'offre standard.
          </Text>
        )}

        {canManage && (
          <Stack gap="xs" mt={4}>
            {!sub && (
              <Button size="xs" variant="default" onClick={() => setModal("assign")}>
                Attribuer une offre
              </Button>
            )}
            {open && open.status !== "SUSPENDED" && (
              <Button size="xs" variant="default" onClick={() => setModal("change")}>
                Changer d'offre
              </Button>
            )}
            {open?.status === "ACTIVE" || open?.status === "GRACE_PERIOD" ? (
              <Button
                size="xs"
                variant="outline"
                color="orange"
                onClick={() => setModal("suspend")}
              >
                Suspendre l'abonnement
              </Button>
            ) : null}
            {sub?.status === "SUSPENDED" && (
              <Button size="xs" color="teal" onClick={() => setModal("reactivate")}>
                Réactiver l'abonnement
              </Button>
            )}
          </Stack>
        )}
      </Stack>

      <OfferModal
        opened={modal === "assign" || modal === "change"}
        mode={modal === "assign" ? "assign" : "change"}
        clientId={clientId}
        plans={plans.data ?? []}
        currentPlanId={sub?.plan.id}
        onClose={() => setModal(null)}
      />
      <ReasonModal
        opened={modal === "suspend"}
        onClose={() => setModal(null)}
        title="Suspendre l'abonnement"
        warning="Les droits de l'offre sont bloqués jusqu'à réactivation. Les données sont conservées selon la politique de conservation."
        confirmLabel="Suspendre"
        color="orange"
        onConfirm={async (reason) => {
          await suspend.mutateAsync(reason);
        }}
      />
      <ReasonModal
        opened={modal === "reactivate"}
        onClose={() => setModal(null)}
        title="Réactiver l'abonnement"
        warning="Les droits de l'offre sont rétablis. Vérifiez les dates de fin avant de réactiver."
        confirmLabel="Réactiver"
        color="teal"
        onConfirm={async (reason) => {
          await reactivate.mutateAsync(reason);
        }}
      />
    </>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <Group justify="space-between" wrap="nowrap" gap="md">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} ta="right" style={{ wordBreak: "break-word" }}>
        {value}
      </Text>
    </Group>
  );
}

function OfferModal({
  opened,
  mode,
  clientId,
  plans,
  currentPlanId,
  onClose,
}: {
  opened: boolean;
  mode: "assign" | "change";
  clientId: string;
  plans: PlanSummary[];
  currentPlanId?: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [planId, setPlanId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (opened) {
      setPlanId(null);
      setReason("");
      setError(null);
    }
  }, [opened]);

  const options = plans
    .filter((p) => p.isActive && p.id !== currentPlanId)
    .map((p) => ({
      value: p.id,
      label: `${p.name} — conservation ${p.retentionDays + p.extendedRetentionDays} j`,
    }));

  const mutation = useMutation({
    mutationFn: async () => {
      if (mode === "assign") {
        if (!planId) throw new Error("Choisissez une offre.");
        return consoleApi.assignSubscription(clientId, { planId });
      }
      const subscription = await consoleApi.clientSubscription(clientId);
      if (!subscription) throw new Error("Aucun abonnement à modifier.");
      return consoleApi.changePlan(subscription.id, {
        planId: planId!,
        reason: reason.trim() || undefined,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["client-subscription", clientId] }),
        queryClient.invalidateQueries({ queryKey: ["client", clientId] }),
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
      ]);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!planId) {
      setError("Choisissez une offre.");
      return;
    }
    mutation.mutate();
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={mode === "assign" ? "Attribuer une offre" : "Changer d'offre"}
      centered
    >
      <form onSubmit={submit}>
        <Stack gap="md">
          {error && (
            <Alert color="red" variant="light">
              {error}
            </Alert>
          )}
          <Select
            label="Offre"
            placeholder="Sélectionner une offre"
            data={options}
            value={planId}
            onChange={setPlanId}
            searchable
            required
          />
          {mode === "change" && (
            <Textarea
              label="Motif (facultatif)"
              placeholder="Ex. montée en gamme demandée par le client"
              value={reason}
              onChange={(e) => setReason(e.currentTarget.value)}
              maxLength={500}
              autosize
              minRows={2}
            />
          )}
          {mode === "change" && (
            <Text size="xs" c="dimmed">
              Le changement est historisé avec sa date d'effet (§13.3). Une baisse de gamme
              peut réduire les droits et la conservation affichée au client.
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={mutation.isPending}>
              {mode === "assign" ? "Attribuer" : "Changer l'offre"}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

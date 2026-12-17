import { Alert, Button, Group, Modal, Paper, Stack, Text, Textarea } from "@mantine/core";
import {
  type ClientDetail,
  type ClientSubscription,
  type PlanSummary,
  SUBSCRIPTION_EVENT_LABELS,
  SUBSCRIPTION_STATUS_LABELS,
  subscriptionTermsSchema,
} from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StatusPill, type StatusPillTone } from "../../../components/StatusPill";
import { ApiError, errorMessage } from "../../../lib/api-client";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";
import { formatDate, formatPrice } from "../../../lib/identity-format";
import { PlanSelect } from "./PlanSelect";
import {
  SubscriptionTermsFields,
  type TermsErrors,
  initialTerms,
  termsErrors,
  termsFieldOfError,
  termsPayload,
} from "./SubscriptionTermsFields";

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
  const [statusAction, setStatusAction] = useState<"suspend" | "reactivate" | null>(null);
  const [statusReason, setStatusReason] = useState("");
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
          <Row label="Montant" value={formatPrice(sub.priceAmount)} />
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
              {(sub.status === "ACTIVE" || sub.status === "GRACE_PERIOD") && (
                <Button variant="default" c="red" onClick={() => setStatusAction("suspend")}>
                  Suspendre
                </Button>
              )}
              {sub.status === "SUSPENDED" && (
                <Button variant="default" onClick={() => setStatusAction("reactivate")}>
                  Réactiver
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
      {statusAction && (
        <StatusActionModal
          client={client}
          action={statusAction}
          reason={statusReason}
          onReason={setStatusReason}
          onClose={() => {
            setStatusAction(null);
            setStatusReason("");
          }}
        />
      )}
    </Paper>
  );
}

/** Suspension / réactivation : motif obligatoire, tracé au journal d'audit (§13.2). */
function StatusActionModal({
  client,
  action,
  reason,
  onReason,
  onClose,
}: {
  client: ClientDetail;
  action: "suspend" | "reactivate";
  reason: string;
  onReason: (v: string) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const suspend = action === "suspend";
  const save = useMutation({
    mutationFn: () =>
      suspend
        ? clientsApi.suspendSubscription(client.id, { reason: reason.trim() })
        : clientsApi.reactivateSubscription(client.id, { reason: reason.trim() }),
    onSuccess: async (detail) => {
      queryClient.setQueryData(["client", client.id], detail);
      await queryClient.invalidateQueries({ queryKey: ["admin", "clients"] });
      onClose();
    },
  });

  return (
    <Modal
      opened
      onClose={onClose}
      title={
        <Text fw={700} size="lg">
          {suspend ? "Suspendre l'abonnement" : "Réactiver l'abonnement"}
        </Text>
      }
      centered
    >
      <Stack>
        <Text size="sm" c="dimmed">
          {suspend
            ? "La suspension coupe immédiatement les droits de l'offre côté client (conservation standard). L'abonnement et son échéance sont conservés."
            : "La réactivation rend les droits de l'offre au client, aux mêmes dates."}
        </Text>
        <Textarea
          label="Motif"
          placeholder={suspend ? "Motif de la suspension…" : "Motif de la réactivation…"}
          value={reason}
          onChange={(e) => onReason(e.currentTarget.value)}
          maxLength={500}
          autosize
          minRows={2}
        />
        {save.isError && (
          <Alert color="red">{errorMessage(save.error)}</Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button
            color={suspend ? "red" : undefined}
            loading={save.isPending}
            disabled={reason.trim().length < 3}
            onClick={() => save.mutate()}
          >
            {suspend ? "Suspendre" : "Réactiver"}
          </Button>
        </Group>
      </Stack>
    </Modal>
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
            <Text size="xs" c="dimmed">
              {[
                h.periodEndsAt ? `jusqu'au ${formatDate(h.periodEndsAt)}` : "sans échéance",
                h.priceAmount !== null && formatPrice(h.priceAmount),
                h.reason,
                h.changedBy && `par ${h.changedBy}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </Text>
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
  const [terms, setTerms] = useState(() =>
    initialTerms(mode === "assign" ? null : (sub?.priceAmount ?? null)),
  );
  const [errors, setErrors] = useState<TermsErrors>({});
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: consoleApi.plans });
  // Date de début : à l'attribution et au renouvellement après échéance ; durée : sauf changement.
  const fields = {
    start: mode === "assign" || (mode === "renew" && !beforeEnd),
    duration: mode !== "change",
  };

  const save = useMutation({
    mutationFn: () => {
      const id = client.id;
      const conditions = termsPayload(terms, fields);
      if (mode === "assign")
        return clientsApi.assignSubscription(id, { planId: planId ?? "", ...conditions });
      if (mode === "renew")
        return clientsApi.renewSubscription(id, { planId: planId ?? "", ...conditions });
      return clientsApi.changeSubscription(id, {
        planId: planId ?? "",
        reason: reason.trim(),
        priceAmount: conditions.priceAmount,
      });
    },
    onError: (e) => {
      const field = termsFieldOfError(e instanceof ApiError ? e.code : undefined);
      if (field) setErrors({ [field]: errorMessage(e) });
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

  function submit() {
    const parsed = subscriptionTermsSchema.safeParse(termsPayload(terms, fields));
    if (!parsed.success) {
      setErrors(termsErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    save.mutate();
  }

  return (
    <Modal
      opened
      onClose={onClose}
      size="lg"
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
            "Choisissez l'offre et les conditions de la période. La durée proposée est celle de l'offre."}
          {beforeEnd &&
            `L'offre ${sub?.planName} est prolongée à partir de l'échéance du ${formatDate(sub?.endsAt)}. Pour changer d'offre dès maintenant, utilisez « Changer d'offre ».`}
          {mode === "renew" &&
            !beforeEnd &&
            "L'échéance est passée : une nouvelle période démarre, avec la même offre ou une autre."}
          {mode === "change" &&
            `Effet immédiat : les droits de la nouvelle offre s'appliquent tout de suite. L'échéance du ${sub?.endsAt ? formatDate(sub.endsAt) : "contrat"} est conservée.`}
        </Text>

        <PlanSelect
          label="Offre"
          required
          value={planId}
          onChange={(next) => {
            setPlanId(next);
            // Nouvelle offre : la durée proposée redevient celle de l'offre.
            setTerms((t) => ({ ...t, durationDays: undefined }));
          }}
          keepPlanId={mode === "renew" ? sub?.planId : undefined}
          excludePlanId={mode === "change" ? sub?.planId : undefined}
          disabled={beforeEnd}
        />

        <SubscriptionTermsFields
          value={terms}
          onChange={(next) => {
            setTerms(next);
            setErrors({});
          }}
          plan={target}
          errors={errors}
          showStart={fields.start}
          showDuration={fields.duration}
          fixedStart={beforeEnd ? sub?.endsAt : undefined}
          priceDescription={
            mode === "change" ? "Laissez le montant actuel s'il ne change pas" : undefined
          }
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

        {save.error &&
          !termsFieldOfError(save.error instanceof ApiError ? save.error.code : undefined) && (
            <Alert color="red" variant="light">
              {errorMessage(save.error)}
            </Alert>
          )}

        <Group justify="flex-end">
          <Button variant="default" onClick={onClose} disabled={save.isPending}>
            Annuler
          </Button>
          <Button onClick={submit} loading={save.isPending} disabled={!valid}>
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

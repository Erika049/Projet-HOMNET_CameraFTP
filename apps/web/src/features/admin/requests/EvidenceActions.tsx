import { Button, Checkbox, NumberInput, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { type DemandeItem, EVIDENCE_MAX_DURATION_DAYS } from "@camera-ftp/shared";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { consoleApi } from "../../../lib/api/console";

const DANGER_BUTTON = {
  root: { borderColor: "#FECACA", color: "#B91C1C" },
};

type Action =
  | { type: "validate"; durationDays: number; paid: boolean }
  | { type: "reject"; reason: string }
  | { type: "renew"; durationDays: number }
  | { type: "refuseRenewal"; reason: string }
  | { type: "paid" }
  | { type: "lift"; reason: string };

const SUCCESS: Record<Action["type"], string> = {
  validate: "Protection validée.",
  reject: "Demande refusée.",
  renew: "Protection prolongée.",
  refuseRenewal: "Renouvellement refusé.",
  paid: "Paiement enregistré.",
  lift: "Protection levée.",
};

function run(id: string, action: Action): Promise<void> {
  switch (action.type) {
    case "validate":
      return consoleApi.validateEvidence(id, {
        durationDays: action.durationDays,
        paid: action.paid,
      });
    case "reject":
      return consoleApi.rejectEvidence(id, action.reason);
    case "renew":
      return consoleApi.approveEvidenceRenewal(id, { durationDays: action.durationDays });
    case "refuseRenewal":
      return consoleApi.rejectEvidenceRenewal(id, action.reason);
    case "paid":
      return consoleApi.markEvidencePaid(id);
    case "lift":
      return consoleApi.liftEvidence(id, action.reason);
  }
}

const validDuration = (v: number | string) =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= EVIDENCE_MAX_DURATION_DAYS;

/**
 * Décisions HOMNET sur une protection des preuves (§12.3, CON-06, PC-8) : validation avec
 * durée et paiement, décision sur un renouvellement, paiement reçu, levée motivée.
 */
export function EvidenceActions({ item, onDone }: { item: DemandeItem; onDone: () => void }) {
  const [duration, setDuration] = useState<number | string>("");
  const [paid, setPaid] = useState(false);
  const [reason, setReason] = useState("");
  const [liftReason, setLiftReason] = useState("");
  const [lifting, setLifting] = useState(false);

  useEffect(() => {
    setDuration("");
    setPaid(false);
    setReason("");
    setLiftReason("");
    setLifting(false);
  }, [item.id]);

  const act = useMutation({
    mutationFn: (action: Action) => run(item.id, action),
    onSuccess: (_void, action) => {
      notifications.show({ color: "teal", message: SUCCESS[action.type] });
      onDone();
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const ev = item.evidence;
  const pending = item.status === "REQUESTED";
  const active = item.status === "ACTIVE";
  const renewal = active && !!ev?.renewalRequested;
  if (!pending && !active) {
    return (
      <Text size="xs" c="#94A3B8">
        Demande déjà traitée.
      </Text>
    );
  }

  const durationError =
    duration !== "" && !validDuration(duration)
      ? `Entre 1 et ${EVIDENCE_MAX_DURATION_DAYS} jours.`
      : undefined;
  const reasonOk = reason.trim().length >= 3;

  return (
    <Stack gap="md">
      {(pending || renewal) && (
        <>
          <NumberInput
            label={pending ? "Durée de protection (jours)" : "Prolongation (jours)"}
            description={
              renewal ? "La prolongation s'ajoute à la fin actuelle de la protection." : undefined
            }
            required
            min={1}
            max={EVIDENCE_MAX_DURATION_DAYS}
            allowDecimal={false}
            value={duration}
            onChange={setDuration}
            error={durationError}
          />
          {pending && (
            <Checkbox
              label="Paiement reçu"
              description="Sinon, la protection est provisoire jusqu'au paiement et peut être levée s'il n'arrive pas."
              checked={paid}
              onChange={(e) => setPaid(e.currentTarget.checked)}
            />
          )}
          <TextInput
            label={pending ? "Motif en cas de refus" : "Motif en cas de refus du renouvellement"}
            placeholder="Obligatoire pour informer le client…"
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
          />
          <div style={{ display: "flex", gap: 12 }}>
            <Button
              variant="default"
              flex={1}
              styles={DANGER_BUTTON}
              disabled={act.isPending || !reasonOk}
              onClick={() =>
                act.mutate(
                  pending
                    ? { type: "reject", reason: reason.trim() }
                    : { type: "refuseRenewal", reason: reason.trim() },
                )
              }
            >
              {pending ? "Refuser" : "Refuser le renouvellement"}
            </Button>
            <Button
              flex={1}
              loading={act.isPending}
              disabled={!validDuration(duration)}
              onClick={() =>
                act.mutate(
                  pending
                    ? { type: "validate", durationDays: duration as number, paid }
                    : { type: "renew", durationDays: duration as number },
                )
              }
            >
              {pending ? "Valider la protection" : "Accepter le renouvellement"}
            </Button>
          </div>
        </>
      )}

      {active && (
        <div
          style={{
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
            paddingTop: renewal ? 16 : 0,
            borderTop: renewal ? "1px solid #F1F5F9" : undefined,
          }}
        >
          {!ev?.isPaid && (
            <Button
              variant="default"
              loading={act.isPending && act.variables?.type === "paid"}
              disabled={act.isPending}
              onClick={() => act.mutate({ type: "paid" })}
            >
              Marquer payée
            </Button>
          )}
          {!lifting && (
            <Button
              variant="default"
              styles={DANGER_BUTTON}
              disabled={act.isPending}
              onClick={() => setLifting(true)}
            >
              Lever la protection
            </Button>
          )}
        </div>
      )}

      {active && lifting && (
        <Stack gap="sm">
          <TextInput
            label="Motif de levée"
            required
            placeholder="Ex. paiement non reçu, incident clos…"
            value={liftReason}
            onChange={(e) => setLiftReason(e.currentTarget.value)}
            data-autofocus
          />
          <Text size="xs" c="#64748B">
            Les images de la période suivront de nouveau la politique de conservation. Le client est
            informé.
          </Text>
          <div style={{ display: "flex", gap: 12 }}>
            <Button variant="default" flex={1} onClick={() => setLifting(false)}>
              Annuler
            </Button>
            <Button
              flex={1}
              color="red"
              loading={act.isPending && act.variables?.type === "lift"}
              disabled={liftReason.trim().length < 3}
              onClick={() => act.mutate({ type: "lift", reason: liftReason.trim() })}
            >
              Confirmer la levée
            </Button>
          </div>
        </Stack>
      )}
    </Stack>
  );
}

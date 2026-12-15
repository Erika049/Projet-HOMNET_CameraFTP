import { NumberInput, SimpleGrid, TextInput } from "@mantine/core";
import type { PlanSummary, SubscriptionTermsInput } from "@camera-ftp/shared";
import { doualaDay, formatDate } from "../../../lib/identity-format";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Conditions saisies d'une période d'abonnement. `durationDays` non défini = durée de l'offre
 * choisie (affichée par défaut) ; chaîne vide = sans échéance. `priceAmount` vide = non renseigné.
 */
export interface TermsState {
  startsOn: string;
  durationDays: number | "" | undefined;
  priceAmount: number | "";
}

export type TermsErrors = Partial<Record<keyof TermsState, string>>;

export function initialTerms(priceAmount: number | null = null): TermsState {
  return { startsOn: doualaDay(), durationDays: undefined, priceAmount: priceAmount ?? "" };
}

/** Valeurs envoyées à l'API ; les champs non affichés sont omis (valeur par défaut serveur). */
export function termsPayload(
  terms: TermsState,
  fields: { start: boolean; duration: boolean },
): SubscriptionTermsInput {
  return {
    ...(fields.start ? { startsOn: terms.startsOn } : {}),
    ...(fields.duration && terms.durationDays !== undefined
      ? { durationDays: terms.durationDays === "" ? null : terms.durationDays }
      : {}),
    priceAmount: terms.priceAmount === "" ? null : terms.priceAmount,
  };
}

/** Échéance qui résultera des conditions saisies, pour la montrer avant validation. */
function previewEnd(terms: TermsState, plan: PlanSummary | undefined, fixedStart?: string | null) {
  const days =
    terms.durationDays === undefined ? (plan?.validityDays ?? null) : terms.durationDays || null;
  if (days === null) return plan || terms.durationDays !== undefined ? "Sans échéance" : null;
  const today = doualaDay();
  let start: number;
  if (fixedStart) start = Date.parse(fixedStart);
  else if (terms.startsOn === today) start = Date.now();
  else start = Date.parse(`${terms.startsOn}T00:00:00Z`) - 60 * 60 * 1000;
  if (Number.isNaN(start)) return null;
  return `Échéance : ${formatDate(new Date(start + days * DAY_MS).toISOString())}`;
}

/**
 * Champs « Date de début », « Durée » et « Montant » d'une attribution, d'un renouvellement ou
 * d'un changement d'offre. La durée est préremplie avec celle de l'offre choisie.
 */
export function SubscriptionTermsFields({
  value,
  onChange,
  plan,
  errors = {},
  showStart = true,
  showDuration = true,
  fixedStart,
  priceDescription = "Prix convenu pour la période",
}: {
  value: TermsState;
  onChange: (next: TermsState) => void;
  plan: PlanSummary | undefined;
  errors?: TermsErrors;
  showStart?: boolean;
  showDuration?: boolean;
  /** Début imposé (renouvellement avant échéance) : sert seulement au calcul de l'échéance. */
  fixedStart?: string | null;
  priceDescription?: string;
}) {
  const set = <K extends keyof TermsState>(key: K, next: TermsState[K]) =>
    onChange({ ...value, [key]: next });
  const duration =
    value.durationDays === undefined ? (plan?.validityDays ?? "") : value.durationDays;
  const cols = 1 + Number(showStart) + Number(showDuration);

  return (
    <SimpleGrid cols={{ base: 1, sm: cols }} spacing="md">
      {showStart && (
        <TextInput
          label="Date de début"
          type="date"
          required
          value={value.startsOn}
          onChange={(e) => set("startsOn", e.currentTarget.value)}
          error={errors.startsOn}
        />
      )}
      {showDuration && (
        <NumberInput
          label="Durée (jours)"
          description={previewEnd(value, plan, fixedStart) ?? "Selon l'offre"}
          inputWrapperOrder={["label", "input", "description", "error"]}
          placeholder="Sans échéance"
          min={1}
          max={3650}
          allowDecimal={false}
          allowNegative={false}
          clampBehavior="none"
          value={duration}
          onChange={(v) => set("durationDays", typeof v === "number" ? v : "")}
          error={errors.durationDays}
        />
      )}
      <NumberInput
        label="Montant (FCFA)"
        description={priceDescription}
        inputWrapperOrder={["label", "input", "description", "error"]}
        placeholder="Non renseigné"
        min={0}
        allowDecimal={false}
        allowNegative={false}
        clampBehavior="none"
        thousandSeparator=" "
        value={value.priceAmount}
        onChange={(v) => set("priceAmount", typeof v === "number" ? v : "")}
        error={errors.priceAmount}
      />
    </SimpleGrid>
  );
}

/** Erreurs de validation des conditions, par champ. */
export function termsErrors(issues: { path: PropertyKey[]; message: string }[]): TermsErrors {
  const out: TermsErrors = {};
  for (const issue of issues) {
    const key = issue.path[0] as keyof TermsState;
    if (key === "startsOn" || key === "durationDays" || key === "priceAmount")
      out[key] ??= issue.message;
  }
  return out;
}

/** Champ concerné par une erreur métier de l'API sur les conditions. */
export function termsFieldOfError(code: string | undefined): keyof TermsState | null {
  if (code === "SUBSCRIPTION_START_INVALID" || code === "SUBSCRIPTION_START_RANGE")
    return "startsOn";
  if (code === "SUBSCRIPTION_PERIOD_PAST") return "durationDays";
  return null;
}

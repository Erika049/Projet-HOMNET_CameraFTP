import { Select, type SelectProps } from "@mantine/core";
import type { PlanSummary } from "@camera-ftp/shared";
import { useQuery } from "@tanstack/react-query";
import { consoleApi } from "../../../lib/api/console";

/** Résumé d'une offre pour la liste : caméras et durée de la période. */
export function planHint(plan: PlanSummary): string {
  const cameras = plan.maxCameras === null ? "caméras sur devis" : `${plan.maxCameras} caméras`;
  const period = plan.validityDays === null ? "sans échéance" : `${plan.validityDays} jours`;
  return `${cameras} · ${period}`;
}

/**
 * Liste des offres proposées (actives), pour attribuer, renouveler ou changer l'offre d'un
 * client. `keepPlanId` garde dans la liste l'offre actuelle du client même si elle n'est plus
 * proposée (renouvellement à l'identique).
 */
export function PlanSelect({
  value,
  onChange,
  keepPlanId,
  excludePlanId,
  ...props
}: Omit<SelectProps, "data" | "value" | "onChange"> & {
  value: string | null;
  onChange: (planId: string | null) => void;
  keepPlanId?: string;
  excludePlanId?: string;
}) {
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: consoleApi.plans });
  const data = (plans.data ?? [])
    .filter((p) => (p.isActive || p.id === keepPlanId) && p.id !== excludePlanId)
    .map((p) => ({ value: p.id, label: `${p.name} (${planHint(p)})` }));

  return (
    <Select
      {...props}
      data={data}
      value={value}
      onChange={onChange}
      placeholder={plans.isLoading ? "Chargement des offres…" : "Choisissez une offre"}
      nothingFoundMessage="Aucune offre disponible"
      disabled={plans.isLoading || props.disabled}
      error={plans.isError ? "Impossible de charger les offres." : props.error}
      allowDeselect={false}
    />
  );
}

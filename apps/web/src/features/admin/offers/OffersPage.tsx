import {
  Button,
  Card,
  Group,
  Modal,
  NumberInput,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { PlanSummary, PlanUpdateInput } from "@camera-ftp/shared";
import { consoleApi } from "../../../lib/api/console";
import { formatBytes, formatNumber } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";

interface FieldSpec {
  key: keyof PlanUpdateInput;
  label: string;
  hint?: string;
  suffix?: string;
}

const EDITABLE_FIELDS: FieldSpec[] = [
  { key: "maxCameras", label: "Caméras max.", hint: "vide = illimité" },
  { key: "minCaptureIntervalSec", label: "Intervalle min. (s)", hint: "3 = 1 image / 3 s" },
  { key: "retentionDays", label: "Conservation (jours)", hint: "ex. 7" },
  { key: "extendedRetentionDays", label: "Prolongation (jours)", hint: "ex. 30 en Premium" },
  { key: "storageQuotaBytes", label: "Stockage (octets)", hint: "vide = illimité" },
  { key: "maxConcurrentVideoJobs", label: "Vidéos simultanées" },
  { key: "maxVideoPeriodHours", label: "Période vidéo max. (h)" },
  { key: "maxStoredVideos", label: "Vidéos conservées", hint: "vide = illimité" },
  { key: "maxExportsPerMonth", label: "Exports / mois", hint: "vide = illimité" },
  { key: "validityDays", label: "Validité (jours)", hint: "vide = sans expiration" },
];

function describe(plan: PlanSummary): { label: string; value: string }[] {
  return [
    {
      label: "Caméras",
      value: plan.isCustom
        ? "Sur devis"
        : plan.maxCameras === null
          ? "Illimitées"
          : `jusqu'à ${plan.maxCameras}`,
    },
    {
      label: "Fréquence max.",
      value: plan.minCaptureIntervalSec === 1 ? "1 image / s" : `1 image / ${plan.minCaptureIntervalSec} s`,
    },
    {
      label: "Résolution max.",
      value:
        plan.maxImageWidth && plan.maxImageHeight
          ? `${plan.maxImageWidth} × ${plan.maxImageHeight}`
          : "-",
    },
    {
      label: "Conservation",
      value: `${plan.retentionDays} + ${plan.extendedRetentionDays} jours`,
    },
    {
      label: "Stockage",
      value: plan.storageQuotaBytes === null
        ? plan.isCustom
          ? "Sur devis"
          : "Illimité"
        : formatBytes(plan.storageQuotaBytes),
    },
    {
      label: "Période vidéo max.",
      value: plan.maxVideoPeriodHours ? `${plan.maxVideoPeriodHours} h` : "-",
    },
    {
      label: "Clients",
      value: formatNumber(plan.clientCount),
    },
  ];
}

/** Page Offres (maquette « Offres ») : cartes des offres et paramétrage des valeurs. */
export function OffersPage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<PlanSummary | null>(null);
  const [draft, setDraft] = useState<Record<string, number | string | boolean | null>>({});

  const { data: plans, isLoading } = useQuery({
    queryKey: ["admin", "plans"],
    queryFn: consoleApi.plans,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: PlanUpdateInput }) =>
      consoleApi.updatePlan(id, body),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Offre mise à jour." });
      void queryClient.invalidateQueries({ queryKey: ["admin", "plans"] });
      setEditing(null);
    },
    onError: (e: Error) => notifications.show({ color: "red", message: e.message }),
  });

  const openEdit = (plan: PlanSummary) => {
    setDraft({
      name: plan.name,
      description: plan.description ?? "",
      isActive: plan.isActive,
      maxCameras: plan.maxCameras,
      minCaptureIntervalSec: plan.minCaptureIntervalSec,
      maxImageWidth: plan.maxImageWidth,
      maxImageHeight: plan.maxImageHeight,
      retentionDays: plan.retentionDays,
      extendedRetentionDays: plan.extendedRetentionDays,
      storageQuotaBytes: plan.storageQuotaBytes,
      maxConcurrentVideoJobs: plan.maxConcurrentVideoJobs,
      maxVideoPeriodHours: plan.maxVideoPeriodHours,
      maxStoredVideos: plan.maxStoredVideos,
      maxExportsPerMonth: plan.maxExportsPerMonth,
      validityDays: plan.validityDays,
    });
    setEditing(plan);
  };

  const save = () => {
    if (!editing) return;
    const body: PlanUpdateInput = {};
    for (const [key, value] of Object.entries(draft)) {
      if (key === "name" || key === "description") {
        (body as Record<string, unknown>)[key] = typeof value === "string" ? value : null;
      } else if (key === "isActive") {
        body.isActive = Boolean(value);
      } else {
        const num = value === "" || value === null ? null : Number(value);
        (body as Record<string, unknown>)[key] = num;
      }
    }
    updateMutation.mutate({ id: editing.id, body });
  };

  return (
    <Stack gap="lg">
      <div>
        <Title order={1} fz={26}>
          Offres
        </Title>
        <Text size="sm" c="dimmed">
          Les valeurs sont modifiables sans redéploiement et s'appliquent à tous les clients de
          l'offre.
        </Text>
      </div>

      {isLoading ? (
        <Text size="sm" c="dimmed">
          Chargement…
        </Text>
      ) : (
        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg">
          {(plans ?? []).map((plan) => (
            <Card key={plan.id} withBorder radius="lg" padding="lg">
              <Group justify="space-between" mb="xs">
                <Text fw={700} fz={18}>
                  {plan.name}
                </Text>
                <Text size="xs" c="dimmed">
                  {plan.clientCount} client{plan.clientCount > 1 ? "s" : ""}
                </Text>
              </Group>
              {plan.description ? (
                <Text size="sm" c="dimmed" mb="md">
                  {plan.description}
                </Text>
              ) : (
                <div style={{ height: 8 }} />
              )}
              <Stack gap="xs" mb="md">
                {describe(plan).map((row) => (
                  <Group key={row.label} justify="space-between" wrap="nowrap">
                    <Text size="sm" c="dimmed">
                      {row.label}
                    </Text>
                    <Text size="sm" fw={600} ta="right">
                      {row.value}
                    </Text>
                  </Group>
                ))}
              </Stack>
              {!plan.isCustom && can(user, "settings.manage") && (
                <Button variant="default" size="xs" onClick={() => openEdit(plan)}>
                  Modifier les valeurs
                </Button>
              )}
            </Card>
          ))}
          {plans?.length === 0 && (
            <Text size="sm" c="dimmed">
              Aucune offre configurée.
            </Text>
          )}
        </SimpleGrid>
      )}

      <Modal
        opened={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Modifier l'offre ${editing.name}` : ""}
        size="lg"
      >
        {editing && (
          <Stack>
            <TextInput
              label="Nom de l'offre"
              value={String(draft.name ?? "")}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.currentTarget.value }))}
            />
            <TextInput
              label="Description"
              value={String(draft.description ?? "")}
              onChange={(e) => setDraft((d) => ({ ...d, description: e.currentTarget.value }))}
            />
            <Switch
              label="Offre active"
              checked={Boolean(draft.isActive)}
              onChange={(e) => setDraft((d) => ({ ...d, isActive: e.currentTarget.checked }))}
            />
            <SimpleGrid cols={2}>
              {EDITABLE_FIELDS.map((f) => (
                <NumberInput
                  key={f.key}
                  label={f.label}
                  description={f.hint}
                  value={draft[f.key] === null || draft[f.key] === undefined ? "" : Number(draft[f.key])}
                  onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v === "" ? null : Number(v) }))}
                  min={0}
                  allowDecimal={false}
                />
              ))}
            </SimpleGrid>
            <Group justify="flex-end" mt="sm">
              <Button variant="default" onClick={() => setEditing(null)}>
                Annuler
              </Button>
              <Button onClick={save} loading={updateMutation.isPending}>
                Enregistrer
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}

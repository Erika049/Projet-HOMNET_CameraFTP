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
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type {
  PlanCreateInput,
  PlanSummary,
  PlanUpdateInput,
  QuotaExceedance,
} from "@camera-ftp/shared";
import { QUOTA_METRIC_LABELS } from "@camera-ftp/shared";
import { IconAlert, IconCopy, IconPlus } from "../../../components/ui-icons";
import { consoleApi } from "../../../lib/api/console";
import { formatBytes, formatNumber } from "../../../lib/format";
import { can, useSession } from "../../../lib/session";

interface FieldSpec {
  key: keyof PlanUpdateInput;
  label: string;
  hint?: string;
}

const EDITABLE_FIELDS: FieldSpec[] = [
  { key: "maxCameras", label: "Caméras max.", hint: "vide = illimité" },
  { key: "minCaptureIntervalSec", label: "Intervalle min. (s)", hint: "3 = 1 image / 3 s" },
  { key: "maxImageWidth", label: "Largeur image max.", hint: "vide = illimité" },
  { key: "maxImageHeight", label: "Hauteur image max.", hint: "vide = illimité" },
  { key: "retentionDays", label: "Conservation (jours)" },
  { key: "extendedRetentionDays", label: "Prolongation (jours)" },
  { key: "maxConcurrentVideoJobs", label: "Générations simultanées" },
  { key: "maxVideoPeriodHours", label: "Période vidéo max. (h)" },
  { key: "maxStoredVideos", label: "Vidéos conservées", hint: "vide = illimité" },
  { key: "maxExportsPerMonth", label: "Exports / mois", hint: "vide = illimité" },
  { key: "validityDays", label: "Validité (jours)", hint: "vide = sans expiration" },
];

type BadgeTone = "standard" | "premium" | "entreprise";

const BADGE_TONES: Record<
  string,
  { tone: BadgeTone; colors: { text: string; bg: string; dot: string } }
> = {
  STANDARD: {
    tone: "standard",
    colors: { text: "#1E293B", bg: "#F1F5F9", dot: "#64748B" },
  },
  PREMIUM: {
    tone: "premium",
    colors: { text: "#1D4ED8", bg: "#EFF6FF", dot: "#3B82F6" },
  },
  ENTREPRISE: {
    tone: "entreprise",
    colors: { text: "#B45309", bg: "#FFFBEB", dot: "#F59E0B" },
  },
};

const CHANNEL_LABELS: Record<string, string> = {
  EMAIL: "E-mail",
  PHONE: "téléphone",
  WHATSAPP: "WhatsApp",
};

function assistanceLabel(plan: PlanSummary): string {
  if (plan.isCustom) return "Dédiée";
  return plan.supportChannels.length
    ? plan.supportChannels.map((c) => CHANNEL_LABELS[c] ?? c).join(", ")
    : "-";
}

function detailRows(plan: PlanSummary): { label: string; value: string }[] {
  if (plan.isCustom) {
    return [
      { label: "Caméras", value: "Sur devis" },
      { label: "Fréquence max.", value: "Sur devis" },
      { label: "Résolution max.", value: "Sur devis" },
      { label: "Conservation", value: "Sur devis" },
      { label: "Stockage", value: "Sur devis" },
      { label: "Générations simultanées", value: "Sur devis" },
      { label: "Période vidéo max.", value: "Sur devis" },
      { label: "Assistance", value: "Dédiée" },
    ];
  }
  return [
    {
      label: "Caméras",
      value: plan.maxCameras === null ? "Illimitées" : `jusqu'à ${plan.maxCameras}`,
    },
    {
      label: "Fréquence max.",
      value:
        plan.minCaptureIntervalSec === 1
          ? "1 image / s"
          : `1 image / ${plan.minCaptureIntervalSec} s`,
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
      value:
        plan.extendedRetentionDays > 0
          ? `${plan.retentionDays} + ${plan.extendedRetentionDays} jours`
          : `${plan.retentionDays} jours`,
    },
    {
      label: "Stockage",
      value: plan.storageQuotaBytes === null ? "Illimité" : formatBytes(plan.storageQuotaBytes),
    },
    { label: "Générations simultanées", value: String(plan.maxConcurrentVideoJobs) },
    { label: "Période vidéo max.", value: `${plan.maxVideoPeriodHours} h` },
    { label: "Assistance", value: assistanceLabel(plan) },
  ];
}

function draftFrom(plan: PlanSummary | null): Record<string, number | string | boolean | null> {
  if (!plan) {
    return {
      code: "",
      name: "",
      description: "",
      isActive: true,
      isCustom: false,
      maxCameras: null,
      minCaptureIntervalSec: 3,
      maxImageWidth: null,
      maxImageHeight: null,
      retentionDays: 7,
      extendedRetentionDays: 0,
      storageQuotaGo: null,
      maxConcurrentVideoJobs: 1,
      maxVideoPeriodHours: 24,
      maxStoredVideos: null,
      maxExportsPerMonth: null,
      validityDays: null,
    };
  }
  return {
    code: plan.code,
    name: plan.name,
    description: plan.description ?? "",
    isActive: plan.isActive,
    isCustom: plan.isCustom,
    maxCameras: plan.maxCameras,
    minCaptureIntervalSec: plan.minCaptureIntervalSec,
    maxImageWidth: plan.maxImageWidth,
    maxImageHeight: plan.maxImageHeight,
    retentionDays: plan.retentionDays,
    extendedRetentionDays: plan.extendedRetentionDays,
    storageQuotaGo: plan.storageQuotaBytes === null ? null : plan.storageQuotaBytes / 1e9,
    maxConcurrentVideoJobs: plan.maxConcurrentVideoJobs,
    maxVideoPeriodHours: plan.maxVideoPeriodHours,
    maxStoredVideos: plan.maxStoredVideos,
    maxExportsPerMonth: plan.maxExportsPerMonth,
    validityDays: plan.validityDays,
  };
}

/** Page Offres (maquette « Offres ») : cartes des offres, création, duplication, modification. */
export function OffersPage() {
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<PlanSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Record<string, number | string | boolean | null>>({});

  const { data: plans, isLoading } = useQuery({
    queryKey: ["admin", "plans"],
    queryFn: consoleApi.plans,
  });

  const { data: quotas } = useQuery({
    queryKey: ["admin", "quotas"],
    queryFn: consoleApi.quotaExceedances,
  });

  const invalidate = () => void queryClient.invalidateQueries({ queryKey: ["admin", "plans"] });

  const onError = (e: Error) => notifications.show({ color: "red", message: e.message });

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: PlanUpdateInput }) =>
      consoleApi.updatePlan(id, body),
    onSuccess: () => {
      notifications.show({ color: "teal", message: "Offre mise à jour." });
      invalidate();
      setEditing(null);
    },
    onError,
  });

  const createMutation = useMutation({
    mutationFn: (body: PlanCreateInput) => consoleApi.createPlan(body),
    onSuccess: (plan) => {
      notifications.show({ color: "teal", message: `Offre « ${plan.name} » créée.` });
      invalidate();
      setCreating(false);
    },
    onError,
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) => consoleApi.duplicatePlan(id),
    onSuccess: (plan) => {
      notifications.show({
        color: "teal",
        message: `Offre dupliquée : « ${plan.name} » (inactive).`,
      });
      invalidate();
    },
    onError,
  });

  const canManage = can(user, "settings.manage");

  const openCreate = () => {
    setDraft(draftFrom(null));
    setCreating(true);
  };

  const openEdit = (plan: PlanSummary) => {
    setDraft(draftFrom(plan));
    setEditing(plan);
  };

  const numericBody = (): Record<string, number | null> => {
    const body: Record<string, number | null> = {};
    for (const f of EDITABLE_FIELDS) {
      const v = draft[f.key];
      body[f.key] = v === "" || v === null || v === undefined ? null : Number(v);
    }
    const go = draft.storageQuotaGo;
    body.storageQuotaBytes =
      go === "" || go === null || go === undefined ? null : Math.round(Number(go) * 1e9);
    return body;
  };

  const saveEdit = () => {
    if (!editing) return;
    const body: PlanUpdateInput = {
      name: String(draft.name ?? ""),
      description: String(draft.description ?? "") || null,
      isActive: Boolean(draft.isActive),
      ...numericBody(),
    };
    updateMutation.mutate({ id: editing.id, body });
  };

  const saveCreate = () => {
    const body: PlanCreateInput = {
      code: String(draft.code ?? "")
        .trim()
        .toUpperCase(),
      name: String(draft.name ?? "").trim(),
      description: String(draft.description ?? "") || null,
      isCustom: Boolean(draft.isCustom),
      ...numericBody(),
    };
    createMutation.mutate(body);
  };

  const fieldInput = (f: FieldSpec) => (
    <NumberInput
      key={f.key}
      label={f.label}
      description={f.hint}
      value={draft[f.key] === null || draft[f.key] === undefined ? "" : Number(draft[f.key])}
      onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v === "" ? null : Number(v) }))}
      min={0}
      allowDecimal={false}
    />
  );

  const formatUsage = (e: QuotaExceedance): string =>
    e.metric === "STORAGE"
      ? `${formatBytes(e.used)} / ${formatBytes(e.limit)}`
      : `${formatNumber(e.used)} / ${formatNumber(e.limit)}`;

  const formFields = (isCreate: boolean) => (
    <>
      {isCreate && (
        <TextInput
          label="Code de l'offre *"
          placeholder="Ex. STANDARD, PREMIUM…"
          value={String(draft.code ?? "")}
          onChange={(e) => {
            const code = e.currentTarget.value.toUpperCase();
            setDraft((d) => ({ ...d, code }));
          }}
        />
      )}
      <TextInput
        label="Nom de l'offre *"
        value={String(draft.name ?? "")}
        onChange={(e) => {
          const name = e.currentTarget.value;
          setDraft((d) => ({ ...d, name }));
        }}
      />
      <TextInput
        label="Description"
        value={String(draft.description ?? "")}
        onChange={(e) => {
          const description = e.currentTarget.value;
          setDraft((d) => ({ ...d, description }));
        }}
      />
      {isCreate && (
        <Switch
          label="Offre sur devis (valeurs négociées par client)"
          checked={Boolean(draft.isCustom)}
          onChange={(e) => {
            const isCustom = e.currentTarget.checked;
            setDraft((d) => ({ ...d, isCustom }));
          }}
        />
      )}
      {!isCreate && (
        <Switch
          label="Offre active"
          checked={Boolean(draft.isActive)}
          onChange={(e) => {
            const isActive = e.currentTarget.checked;
            setDraft((d) => ({ ...d, isActive }));
          }}
        />
      )}
      <SimpleGrid cols={2}>
        {EDITABLE_FIELDS.slice(0, 6).map((f) => fieldInput(f))}
        <NumberInput
          label="Stockage (Go)"
          description="vide = illimité"
          value={
            draft.storageQuotaGo === null || draft.storageQuotaGo === undefined
              ? ""
              : Number(draft.storageQuotaGo)
          }
          onChange={(v) => setDraft((d) => ({ ...d, storageQuotaGo: v === "" ? null : Number(v) }))}
          min={0}
          allowDecimal={false}
        />
        {EDITABLE_FIELDS.slice(6).map((f) => fieldInput(f))}
      </SimpleGrid>
    </>
  );

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={1} fz={24} fw={700} c="#1E293B">
            Offres
          </Title>
          <Text size="sm" c="#94A3B8">
            Les valeurs sont modifiables sans redéploiement et s'appliquent à tous les clients de
            l'offre.
          </Text>
        </div>
        {canManage && (
          <Button leftSection={<IconPlus size={16} />} onClick={openCreate}>
            Nouvelle offre
          </Button>
        )}
      </Group>

      {isLoading ? (
        <Text size="sm" c="dimmed">
          Chargement…
        </Text>
      ) : (
        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="lg" verticalSpacing="lg">
          {(plans ?? []).map((plan) => {
            const badge = BADGE_TONES[plan.code] ?? BADGE_TONES.PREMIUM!;
            const active = plan.code === "PREMIUM";
            return (
              <Card
                key={plan.id}
                withBorder
                radius={10}
                padding="lg"
                style={active ? { border: "2px solid #2563EB" } : undefined}
              >
                <Group justify="space-between" align="center" mb={20} wrap="nowrap">
                  <Text fw={700} fz={18}>
                    {plan.name}
                  </Text>
                  <span
                    style={{
                      padding: "4px 10px",
                      borderRadius: 12,
                      fontSize: 11,
                      fontWeight: 600,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      background: badge.colors.bg,
                      color: badge.colors.text,
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        background: badge.colors.dot,
                        display: "inline-block",
                      }}
                    />
                    {formatNumber(plan.clientCount)} clients
                  </span>
                  {!plan.isActive && (
                    <span
                      style={{
                        padding: "4px 10px",
                        borderRadius: 12,
                        fontSize: 11,
                        fontWeight: 600,
                        background: "#F1F5F9",
                        color: "#475569",
                      }}
                    >
                      Inactive
                    </span>
                  )}
                </Group>

                <Stack gap={0} mb={16}>
                  {detailRows(plan).map((row, i, arr) => (
                    <div
                      key={row.label}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 13,
                        padding: "10px 0",
                        borderBottom:
                          i < arr.length - 1 ? "1px solid #F1F5F9" : "1px solid transparent",
                      }}
                    >
                      <span style={{ color: "#94A3B8" }}>{row.label}</span>
                      <span style={{ fontWeight: 500, color: "#1E293B", textAlign: "right" }}>
                        {row.value}
                      </span>
                    </div>
                  ))}
                </Stack>

                {canManage && (
                  <Group
                    gap="sm"
                    mt="auto"
                    pt={16}
                    style={{ borderTop: "1px solid #F1F5F9" }}
                    wrap="nowrap"
                  >
                    <Button size="compact-sm" variant="default" onClick={() => openEdit(plan)}>
                      Modifier
                    </Button>
                    <UnstyledButton
                      onClick={() => duplicateMutation.mutate(plan.id)}
                      disabled={duplicateMutation.isPending}
                      style={{ color: "#2563EB", fontSize: 12, fontWeight: 500 }}
                    >
                      <Group gap={6} wrap="nowrap" component="span">
                        <IconCopy size={14} /> Dupliquer
                      </Group>
                    </UnstyledButton>
                  </Group>
                )}
              </Card>
            );
          })}
          {plans?.length === 0 && (
            <Text size="sm" c="dimmed">
              Aucune offre configurée.
            </Text>
          )}
        </SimpleGrid>
      )}

      {quotas && quotas.exceedances.length > 0 && (
        <Card withBorder radius={10} padding="lg">
          <Group gap={8} mb="sm">
            <IconAlert size={18} color="#B45309" />
            <Text fw={700} fz={15}>
              Dépassements de quotas constatés
            </Text>
          </Group>
          <Text size="xs" c="#64748B" mb="md">
            Clients dont la consommation dépasse les limites de leur offre active ou en période
            de grâce.
          </Text>
          <Stack gap={0}>
            {quotas.exceedances.map((e, i) => (
              <div
                key={`${e.clientId}-${e.metric}-${i}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 13,
                  padding: "10px 0",
                  borderBottom:
                    i < quotas.exceedances.length - 1 ? "1px solid #F1F5F9" : "none",
                }}
              >
                <div>
                  <Text fw={500} size="sm" c="#1E293B">
                    {e.clientName}
                  </Text>
                  <Text size="xs" c="#94A3B8">
                    {e.planName} · {QUOTA_METRIC_LABELS[e.metric]}
                  </Text>
                </div>
                <Text fw={600} size="sm" c="#B45309">
                  {formatUsage(e)}
                </Text>
              </div>
            ))}
          </Stack>
        </Card>
      )}

      <div
        style={{
          background: "#FFFBEB",
          border: "1px solid #FDE68A",
          color: "#B45309",
          padding: "16px 20px",
          borderRadius: 10,
          display: "flex",
          alignItems: "flex-start",
          gap: 12,
        }}
      >
        <IconAlert size={20} style={{ marginTop: 2, flexShrink: 0 }} />
        <div>
          <Text fw={600} size="sm" c="#B45309">
            Modifier une offre change les limites de tous ses clients
          </Text>
          <Text size="xs" c="#92400E" style={{ lineHeight: 1.5 }}>
            Une baisse (par exemple de la conservation) est notifiée aux clients avant application.
            Chaque changement est historisé dans le journal d'audit.
          </Text>
        </div>
      </div>

      <Modal opened={creating} onClose={() => setCreating(false)} title="Nouvelle offre" size="lg">
        <Stack>
          {formFields(true)}
          <Group justify="flex-end" mt="sm">
            <Button variant="default" onClick={() => setCreating(false)}>
              Annuler
            </Button>
            <Button
              onClick={saveCreate}
              loading={createMutation.isPending}
              disabled={!String(draft.code ?? "").trim() || !String(draft.name ?? "").trim()}
            >
              Créer l'offre
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Modifier l'offre ${editing.name}` : ""}
        size="lg"
      >
        {editing && (
          <Stack>
            {formFields(false)}
            <Group justify="flex-end" mt="sm">
              <Button variant="default" onClick={() => setEditing(null)}>
                Annuler
              </Button>
              <Button onClick={saveEdit} loading={updateMutation.isPending}>
                Enregistrer
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}

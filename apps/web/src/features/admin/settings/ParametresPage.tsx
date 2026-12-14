import {
  Button,
  Group,
  Loader,
  Paper,
  Select,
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
import { useEffect, useMemo, useState } from "react";
import { IconHelp } from "../../../components/icons";
import { consoleApi } from "../../../lib/api/console";
import { errorMessage } from "../../../lib/api-client";
import { StaffTeamPanel } from "../staff/StaffPage";

const TABS = [
  { value: "general", label: "Général" },
  { value: "notifications", label: "Notifications" },
  { value: "security", label: "Sécurité" },
  { value: "retention", label: "Conservation" },
  { value: "team", label: "Équipe HOMNET" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

type FieldKind = "text" | "email" | "select" | "toggle";

interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  /** Options pour kind=select : la valeur stockée est convertie via `parse`. */
  options?: { value: string; label: string }[];
  parse?: (raw: string) => unknown;
  /** Description sous le libellé (interrupteurs). */
  hint?: string;
}

const toNumber = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : v;
};

const GENERAL_FIELDS: FieldDef[] = [
  { key: "platform.name", label: "Nom de la plateforme", kind: "text" },
  { key: "platform.ftp_host", label: "Adresse du serveur FTP", kind: "text" },
  {
    key: "platform.timezone",
    label: "Fuseau horaire",
    kind: "select",
    options: [
      { value: "Africa/Douala", label: "Africa/Douala (UTC+1)" },
      { value: "Africa/Lagos", label: "Africa/Lagos (UTC+1)" },
      { value: "UTC", label: "UTC (UTC+0)" },
    ],
  },
  {
    key: "platform.language",
    label: "Langue",
    kind: "select",
    options: [
      { value: "fr", label: "Français" },
      { value: "en", label: "English" },
    ],
  },
  { key: "platform.support_email", label: "E-mail du support", kind: "email" },
  { key: "platform.support_phone", label: "Téléphone du support", kind: "text" },
];

const SECURITY_FIELDS: FieldDef[] = [
  {
    key: "security.otp_ttl_seconds",
    label: "Validité du code OTP",
    kind: "select",
    options: [
      { value: "180", label: "3 minutes" },
      { value: "300", label: "5 minutes" },
      { value: "600", label: "10 minutes" },
    ],
    parse: toNumber,
  },
  {
    key: "security.otp_max_attempts",
    label: "Tentatives avant blocage",
    kind: "select",
    options: [
      { value: "3", label: "3" },
      { value: "5", label: "5" },
      { value: "10", label: "10" },
    ],
    parse: toNumber,
  },
  {
    key: "security.session_ttl_hours",
    label: "Durée de session",
    kind: "select",
    options: [
      { value: "4", label: "4 heures" },
      { value: "8", label: "8 heures" },
      { value: "12", label: "12 heures" },
      { value: "24", label: "24 heures" },
    ],
    parse: toNumber,
  },
  {
    key: "security.download_link_ttl_seconds",
    label: "Validité des liens de téléchargement",
    kind: "select",
    options: [
      { value: "300", label: "5 minutes" },
      { value: "900", label: "15 minutes" },
      { value: "3600", label: "1 heure" },
    ],
    parse: toNumber,
  },
];

const NOTIFICATION_FIELDS: FieldDef[] = [
  {
    key: "notifications.otp_whatsapp_enabled",
    label: "Code OTP par WhatsApp",
    kind: "toggle",
    hint: "Canal principal pour la vérification en deux étapes",
  },
  {
    key: "notifications.otp_sms_fallback_enabled",
    label: "Repli par SMS",
    kind: "toggle",
    hint: "Proposé si WhatsApp n'est pas reçu",
  },
  {
    key: "notifications.camera_offline_alert_enabled",
    label: "Alerte caméra hors ligne",
    kind: "toggle",
    hint: "Prévient le client et HOMNET après 30 minutes sans image",
  },
  {
    key: "notifications.daily_summary_enabled",
    label: "Résumé quotidien par e-mail",
    kind: "toggle",
    hint: "Envoyé aux administrateurs à 7 h",
  },
];

const RETENTION_FIELDS: FieldDef[] = [
  {
    key: "retention.grace_period_days",
    label: "Délai de grâce avant suppression",
    kind: "select",
    options: [
      { value: "7", label: "7 jours" },
      { value: "15", label: "15 jours" },
      { value: "30", label: "30 jours" },
    ],
    parse: toNumber,
  },
  {
    key: "retention.auto_archive",
    label: "Archivage automatique",
    kind: "select",
    options: [
      { value: "end_of_retention", label: "À la fin de la conservation" },
      { value: "grace_end", label: "Fin du délai de grâce" },
      { value: "never", label: "Jamais" },
    ],
  },
  {
    key: "retention.check_pending_requests",
    label: "Vérifier les exports et preuves avant suppression",
    kind: "toggle",
    hint: "Bloque la suppression d'un dossier concerné par une demande en cours",
  },
];

const CARDS: Record<Exclude<TabValue, "team">, { title: string; fields: FieldDef[] }> = {
  general: { title: "Général", fields: GENERAL_FIELDS },
  notifications: { title: "Notifications", fields: NOTIFICATION_FIELDS },
  security: { title: "Sécurité", fields: SECURITY_FIELDS },
  retention: { title: "Conservation et suppression", fields: RETENTION_FIELDS },
};

/** Paramètres : réglages généraux de la plateforme et équipe HOMNET. */
export function ParametresPage() {
  const [tab, setTab] = useState<TabValue>("general");
  const isSettingsTab = tab !== "team";

  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ["admin-settings"], queryFn: consoleApi.settings });
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saved, setSaved] = useState<Record<string, unknown>>({});
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    if (!settings.data || hydrated) return;
    const map: Record<string, unknown> = {};
    for (const s of settings.data) map[s.key] = s.value;
    setDraft(map);
    setSaved(map);
    setHydrated(true);
  }, [settings.data, hydrated]);

  const dirty = useMemo(
    () =>
      Object.keys(draft).filter(
        (k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k]),
      ).length,
    [draft, saved],
  );

  const save = useMutation({
    mutationFn: async () => {
      const changes = Object.keys(draft).filter(
        (k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k]),
      );
      await Promise.all(changes.map((k) => consoleApi.updateSetting(k, draft[k])));
      return changes.length;
    },
    onSuccess: async (count) => {
      setSaved(draft);
      await queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      notifications.show({
        color: "teal",
        message: count === 0 ? "Aucun changement à enregistrer." : "Paramètres enregistrés.",
      });
    },
    onError: (e: Error) =>
      notifications.show({ color: "red", message: errorMessage(e) }),
  });

  const setField = (key: string, value: unknown) =>
    setDraft((d) => ({ ...d, [key]: value }));

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end" wrap="nowrap">
        <div>
          <Title order={1} fz={24} fw={700} c="#1E293B">
            Paramètres
          </Title>
          <Text size="sm" c="#94A3B8">
            Réglages généraux de la plateforme Camera FTP
          </Text>
        </div>
        {isSettingsTab && (
          <Group gap="sm">
            <Button
              variant="default"
              onClick={() => setDraft(saved)}
              disabled={dirty === 0 || save.isPending}
              styles={{ root: { borderColor: "#E2E8F0", color: "#1E293B" } }}
            >
              Annuler
            </Button>
            <Button
              onClick={() => save.mutate()}
              loading={save.isPending}
              disabled={!hydrated || dirty === 0}
            >
              Enregistrer
            </Button>
          </Group>
        )}
      </Group>

      <div style={{ display: "flex", gap: 24, borderBottom: "1px solid #E2E8F0" }}>
        {TABS.map((t) => {
          const active = t.value === tab;
          return (
            <UnstyledButton
              key={t.value}
              onClick={() => setTab(t.value)}
              style={{
                padding: "12px 4px",
                fontSize: 13,
                fontWeight: active ? 600 : 500,
                color: active ? "#2563EB" : "#64748B",
                borderBottom: active ? "2px solid #2563EB" : "2px solid transparent",
                marginBottom: -1,
                cursor: "pointer",
              }}
            >
              {t.label}
            </UnstyledButton>
          );
        })}
      </div>

      {tab === "team" ? (
        <StaffTeamPanel />
      ) : settings.isLoading ? (
        <Group justify="center" py="xl">
          <Loader color="#2563EB" />
        </Group>
      ) : settings.isError ? (
        <Paper withBorder radius={10} p="xl" style={{ borderColor: "#E2E8F0" }}>
          <Text size="sm" c="red.7" ta="center">
            Impossible de charger les paramètres : {errorMessage(settings.error)}
          </Text>
        </Paper>
      ) : (
        <SettingsCard tab={tab} draft={draft} onChange={setField} />
      )}

      <Text fz={11} c="#94A3B8" ta="right">
        HOMNET · v0.1
      </Text>
    </Stack>
  );
}

function SettingsCard({
  tab,
  draft,
  onChange,
}: {
  tab: Exclude<TabValue, "team">;
  draft: Record<string, unknown>;
  onChange: (key: string, value: unknown) => void;
}) {
  const { title, fields } = CARDS[tab];
  const hasInputs = fields.some((f) => f.kind !== "toggle");
  const hasToggles = fields.some((f) => f.kind === "toggle");

  return (
    <SimpleGrid cols={{ base: 1, md: 2 }} spacing={24} verticalSpacing={24}>
      <Paper withBorder radius={10} p={24} style={{ borderColor: "#E2E8F0" }}>
        <Text fw={700} fz={15} c="#1E293B" mb={20}>
          {title}
        </Text>

        {hasInputs && (
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={16} mb={hasToggles ? 16 : 0}>
            {fields
              .filter((f) => f.kind !== "toggle")
              .map((f) => (
                <FieldInput
                  key={f.key}
                  def={f}
                  value={draft[f.key]}
                  onChange={(v) => onChange(f.key, v)}
                />
              ))}
          </SimpleGrid>
        )}
        {hasToggles && (
          <Stack gap={16}>
            {fields
              .filter((f) => f.kind === "toggle")
              .map((f) => (
                <ToggleRow
                  key={f.key}
                  def={f}
                  checked={draft[f.key] === true}
                  onChange={(v) => onChange(f.key, v)}
                />
              ))}
          </Stack>
        )}

        {tab === "security" && (
          <Group
            gap={12}
            align="flex-start"
            wrap="nowrap"
            mt={8}
            p={16}
            style={{
              background: "#EFF6FF",
              border: "1px solid #BFDBFE",
              borderRadius: 8,
            }}
          >
            <IconHelp size={18} color="#1D4ED8" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <Text fz={13} fw={600} c="#1D4ED8">
                Mots de passe FTP
              </Text>
              <Text fz={11} c="#1E40AF" lh={1.4}>
                Générés automatiquement (16 caractères) et affichés une seule fois à la création
                ou à la régénération.
              </Text>
            </div>
          </Group>
        )}
      </Paper>
    </SimpleGrid>
  );
}

function FieldInput({
  def,
  value,
  onChange,
}: {
  def: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
}) {
  const toString = (v: unknown) => (v === null || v === undefined ? "" : String(v));

  if (def.kind === "select") {
    return (
      <Select
        label={def.label}
        data={def.options ?? []}
        value={toString(value) || null}
        onChange={(v) => onChange(def.parse ? def.parse(v ?? "") : (v ?? ""))}
        allowDeselect={false}
      />
    );
  }
  if (def.kind === "email") {
    return (
      <TextInput
        label={def.label}
        type="email"
        value={toString(value)}
        onChange={(e) => onChange(e.currentTarget.value)}
      />
    );
  }
  return (
    <TextInput
      label={def.label}
      value={toString(value)}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  );
}

function ToggleRow({
  def,
  checked,
  onChange,
}: {
  def: FieldDef;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Group justify="space-between" align="center" wrap="nowrap" gap={16}>
      <div>
        <Text fz={13} fw={600} c="#1E293B">
          {def.label}
        </Text>
        {def.hint && (
          <Text fz={11} c="#94A3B8" lh={1.4}>
            {def.hint}
          </Text>
        )}
      </div>
      <Switch
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
        aria-label={def.label}
        size="md"
        color="#2563EB"
        styles={{
          track: { width: 40, height: 22, minWidth: 40 },
          thumb: { width: 16, height: 16 },
        }}
      />
    </Group>
  );
}

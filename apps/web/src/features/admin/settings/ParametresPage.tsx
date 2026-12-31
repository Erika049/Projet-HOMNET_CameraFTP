import {
  Button,
  Checkbox,
  Group,
  Loader,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  CAMERA_ACTIVITY_SETTINGS,
  CAMERA_OFFLINE_MIN_MINUTES,
  CAMERA_OFFLINE_MISSED_CAPTURES,
  IMAGE_FORMAT_LABELS,
  IMAGE_FORMATS,
  type ImageFormat,
  MANDATORY_IMAGE_FORMATS,
  RECEPTION_MAX_FILE_SIZE_MB,
  RECEPTION_QUARANTINE_RETENTION_DAYS,
  RECEPTION_SETTINGS,
  RETENTION_COMPRESSION_QUALITY,
  RETENTION_GRACE_PERIOD_OPTIONS,
  RETENTION_SETTINGS,
  SETTING_VALUE_SCHEMAS,
} from "@camera-ftp/shared";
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
  { value: "reception", label: "Réception" },
  { value: "retention", label: "Conservation" },
  { value: "team", label: "Équipe HOMNET" },
] as const;

type TabValue = (typeof TABS)[number]["value"];

type FieldKind = "text" | "email" | "select" | "toggle" | "number" | "formats";

interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  /** Options pour kind=select : la valeur stockée est convertie via `parse`. */
  options?: { value: string; label: string }[];
  parse?: (raw: string) => unknown;
  /** Description sous le libellé (interrupteurs) ou sous le champ (nombre, formats). */
  hint?: string;
  /** Bornes et unité pour kind=number. */
  min?: number;
  max?: number;
  suffix?: string;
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
    hint: "Prévient le client et HOMNET quand une caméra passe hors ligne puis à son retour",
  },
  {
    key: "notifications.daily_summary_enabled",
    label: "Résumé quotidien par e-mail",
    kind: "toggle",
    hint: "Envoyé aux administrateurs à 7 h",
  },
];

const RECEPTION_FIELDS: FieldDef[] = [
  {
    key: RECEPTION_SETTINGS.maxFileSizeMb,
    label: "Taille maximale d'une image",
    kind: "number",
    min: RECEPTION_MAX_FILE_SIZE_MB.min,
    max: RECEPTION_MAX_FILE_SIZE_MB.max,
    suffix: " Mo",
    hint: `Entre ${RECEPTION_MAX_FILE_SIZE_MB.min} et ${RECEPTION_MAX_FILE_SIZE_MB.max} Mo. Appliquée aussitôt aux comptes de transfert des caméras.`,
  },
  {
    key: RECEPTION_SETTINGS.allowedFormats,
    label: "Formats acceptés",
    kind: "formats",
    hint: "JPEG et PNG sont toujours acceptés.",
  },
  {
    key: RECEPTION_SETTINGS.quarantineRetentionDays,
    label: "Conservation des fichiers refusés",
    kind: "number",
    min: RECEPTION_QUARANTINE_RETENTION_DAYS.min,
    max: RECEPTION_QUARANTINE_RETENTION_DAYS.max,
    suffix: " j",
    hint: "Fichiers mis en quarantaine à la réception, gardés pour le diagnostic puis supprimés automatiquement. Le journal de réception est conservé.",
  },
  {
    key: CAMERA_ACTIVITY_SETTINGS.offlineMissedCaptures,
    label: "Captures manquées avant « hors ligne »",
    kind: "number",
    min: CAMERA_OFFLINE_MISSED_CAPTURES.min,
    max: CAMERA_OFFLINE_MISSED_CAPTURES.max,
    hint: "Délai calculé sur la fréquence de chaque caméra : 3 captures manquées à 1 image/min = 3 minutes.",
  },
  {
    key: CAMERA_ACTIVITY_SETTINGS.offlineMinMinutes,
    label: "Délai minimal avant « hors ligne »",
    kind: "number",
    min: CAMERA_OFFLINE_MIN_MINUTES.min,
    max: CAMERA_OFFLINE_MIN_MINUTES.max,
    suffix: " min",
    hint: "Jamais moins que ce délai, pour absorber les retards ordinaires du réseau.",
  },
];

const RETENTION_FIELDS: FieldDef[] = [
  {
    key: RETENTION_SETTINGS.gracePeriodDays,
    label: "Délai de grâce avant suppression",
    kind: "select",
    options: RETENTION_GRACE_PERIOD_OPTIONS.map((days) => ({
      value: String(days),
      label: `${days} jours`,
    })),
    parse: toNumber,
    hint: "Derniers jours des 97 de conservation : dossier invisible pour le client, exportable par HOMNET, puis supprimé. 30 jours selon la décision HOMNET (PC-7).",
  },
  {
    key: RETENTION_SETTINGS.autoArchive,
    label: "Archivage automatique",
    kind: "select",
    options: [
      { value: "end_of_retention", label: "À la sortie de l'accès client" },
      { value: "grace_end", label: "Au début du délai de grâce" },
      { value: "never", label: "Jamais" },
    ],
    hint: "Passe le dossier en « Archivé » à l'étape choisie. Un dossier masqué le reste.",
  },
  {
    key: RETENTION_SETTINGS.checkPendingRequests,
    label: "Vérifier les exports et preuves avant suppression",
    kind: "toggle",
    hint: "Reporte la suppression d'un dossier tant qu'un export est en cours sur sa période. Les protections des preuves sont toujours respectées, même désactivé.",
  },
  {
    key: RETENTION_SETTINGS.compressionQuality,
    label: "Qualité des images compressées",
    kind: "number",
    min: RETENTION_COMPRESSION_QUALITY.min,
    max: RETENTION_COMPRESSION_QUALITY.max,
    hint: `Qualité JPEG (${RETENTION_COMPRESSION_QUALITY.min} à ${RETENTION_COMPRESSION_QUALITY.max}) de la copie qui remplace l'original quand un dossier sort de l'accès du client. Résolution conservée ; images sous protection des preuves ou en cours d'export laissées intactes.`,
  },
  {
    key: RETENTION_SETTINGS.compressionQuality,
    label: "Qualité des images compressées",
    kind: "number",
    min: RETENTION_COMPRESSION_QUALITY.min,
    max: RETENTION_COMPRESSION_QUALITY.max,
    hint: `Qualité JPEG (${RETENTION_COMPRESSION_QUALITY.min} à ${RETENTION_COMPRESSION_QUALITY.max}) de la copie qui remplace l'original quand un dossier sort de l'accès du client. Résolution conservée ; images sous protection des preuves ou en cours d'export laissées intactes.`,
  },
];

const CARDS: Record<Exclude<TabValue, "team">, { title: string; fields: FieldDef[] }> = {
  general: { title: "Général", fields: GENERAL_FIELDS },
  notifications: { title: "Notifications", fields: NOTIFICATION_FIELDS },
  security: { title: "Sécurité", fields: SECURITY_FIELDS },
  reception: { title: "Réception des images", fields: RECEPTION_FIELDS },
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
      Object.keys(draft).filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k]))
        .length,
    [draft, saved],
  );

  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: async () => {
      const changes = Object.keys(draft).filter(
        (k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k]),
      );
      const results = await Promise.all(changes.map((k) => consoleApi.updateSetting(k, draft[k])));
      return { count: changes.length, warnings: results.flatMap((r) => r.warning ?? []) };
    },
    onSuccess: async ({ count, warnings }) => {
      setSaved(draft);
      await queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      notifications.show({
        color: "teal",
        message: count === 0 ? "Aucun changement à enregistrer." : "Paramètres enregistrés.",
      });
      for (const warning of warnings) {
        notifications.show({ color: "orange", message: warning, autoClose: false });
      }
    },
    onError: (e: Error) => notifications.show({ color: "red", message: errorMessage(e) }),
  });

  const setField = (key: string, value: unknown) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => ({ ...e, [key]: "" }));
  };

  /** Même validation que le serveur pour les paramètres qui en ont une : rien n'est envoyé sinon. */
  function submit() {
    const next: Record<string, string> = {};
    for (const [key, schema] of Object.entries(SETTING_VALUE_SCHEMAS)) {
      if (!(key in draft)) continue;
      const parsed = schema.safeParse(draft[key]);
      if (!parsed.success) next[key] = parsed.error.issues[0]?.message ?? "Valeur invalide.";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const tabWithError = (Object.keys(CARDS) as Exclude<TabValue, "team">[]).find((t) =>
        CARDS[t].fields.some((f) => next[f.key]),
      );
      if (tabWithError) setTab(tabWithError);
      return;
    }
    save.mutate();
  }

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-end">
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
              onClick={() => {
                setDraft(saved);
                setErrors({});
              }}
              disabled={dirty === 0 || save.isPending}
              styles={{ root: { borderColor: "#E2E8F0", color: "#1E293B" } }}
            >
              Annuler
            </Button>
            <Button onClick={submit} loading={save.isPending} disabled={!hydrated || dirty === 0}>
              Enregistrer
            </Button>
          </Group>
        )}
      </Group>

      <Tabs value={tab} onChange={(v) => v && setTab(v as TabValue)}>
        <Tabs.List>
          {TABS.map((t) => (
            <Tabs.Tab key={t.value} value={t.value}>
              {t.label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
      </Tabs>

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
        <SettingsCard tab={tab} draft={draft} errors={errors} onChange={setField} />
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
  errors,
  onChange,
}: {
  tab: Exclude<TabValue, "team">;
  draft: Record<string, unknown>;
  errors: Record<string, string>;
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
                  error={errors[f.key] || undefined}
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
                Générés automatiquement (16 caractères) et affichés une seule fois à la création ou
                à la régénération.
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
  error,
  onChange,
}: {
  def: FieldDef;
  value: unknown;
  error?: string;
  onChange: (v: unknown) => void;
}) {
  const toString = (v: unknown) => (v === null || v === undefined ? "" : String(v));

  if (def.kind === "number") {
    return (
      <NumberInput
        label={def.label}
        description={def.hint}
        inputWrapperOrder={["label", "input", "description", "error"]}
        value={typeof value === "number" ? value : ""}
        onChange={(v) => onChange(typeof v === "number" ? v : null)}
        min={def.min}
        max={def.max}
        suffix={def.suffix}
        allowDecimal={false}
        allowNegative={false}
        clampBehavior="none"
        error={error}
      />
    );
  }
  if (def.kind === "formats") {
    return <FormatsInput def={def} value={value} error={error} onChange={onChange} />;
  }

  if (def.kind === "select") {
    return (
      <Select
        label={def.label}
        data={def.options ?? []}
        value={toString(value) || null}
        onChange={(v) => onChange(def.parse ? def.parse(v ?? "") : (v ?? ""))}
        allowDeselect={false}
        description={def.hint}
        inputWrapperOrder={["label", "input", "description", "error"]}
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

/** Formats d'image acceptés : JPEG et PNG cochés et verrouillés, BMP et WebP activables. */
function FormatsInput({
  def,
  value,
  error,
  onChange,
}: {
  def: FieldDef;
  value: unknown;
  error?: string;
  onChange: (v: unknown) => void;
}) {
  const selected = Array.isArray(value) ? (value as ImageFormat[]) : [...MANDATORY_IMAGE_FORMATS];
  const toggle = (format: ImageFormat, checked: boolean) =>
    // Ordre stable (celui d'IMAGE_FORMATS) pour comparer brouillon et valeur enregistrée.
    onChange(IMAGE_FORMATS.filter((f) => (f === format ? checked : selected.includes(f))));

  return (
    <Checkbox.Group
      label={def.label}
      description={def.hint}
      inputWrapperOrder={["label", "input", "description", "error"]}
      error={error}
      value={selected}
    >
      <Group gap={16} mt={8} mb={4}>
        {IMAGE_FORMATS.map((format) => {
          const mandatory = MANDATORY_IMAGE_FORMATS.includes(format);
          return (
            <Checkbox
              key={format}
              value={format}
              label={IMAGE_FORMAT_LABELS[format]}
              checked={mandatory || selected.includes(format)}
              disabled={mandatory}
              onChange={(e) => toggle(format, e.currentTarget.checked)}
              color="#2563EB"
            />
          );
        })}
      </Group>
    </Checkbox.Group>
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

import { Group, PasswordInput, Progress, Stack, Text } from "@mantine/core";
import { PASSWORD_RULES } from "@camera-ftp/shared";
import { IconCheck, IconX } from "../../components/ui-icons";

const STRENGTH = ["Très faible", "Faible", "Faible", "Moyenne", "Bonne", "Excellente"];

interface Props {
  value: string;
  confirm: string;
  onChange: (value: string) => void;
  onConfirmChange: (value: string) => void;
  confirmError?: string | null;
}

/** Nouveau mot de passe + confirmation, avec la liste des règles et un indicateur de robustesse. */
export function NewPasswordFields({
  value,
  confirm,
  onChange,
  onConfirmChange,
  confirmError,
}: Props) {
  const passed = PASSWORD_RULES.filter((rule) => rule.test(value)).length;
  // Toutes les règles respectées : « bonne », ou « excellente » à partir de 12 caractères.
  const score =
    passed === PASSWORD_RULES.length
      ? value.length >= 12
        ? 5
        : 4
      : Math.max(0, Math.min(3, passed - 1));
  const color = score >= 4 ? "teal" : score >= 3 ? "yellow" : "red";

  return (
    <Stack gap="sm">
      <PasswordInput
        label="Nouveau mot de passe"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        autoComplete="new-password"
        required
      />
      <div>
        <Progress
          value={value ? (score / 5) * 100 : 0}
          color={color}
          size="sm"
          aria-hidden="true"
        />
        <Text size="xs" c="dimmed" mt={4}>
          Robustesse : {value ? STRENGTH[score]?.toLowerCase() : "-"}
        </Text>
      </div>
      <Stack gap={4} aria-label="Règles du mot de passe">
        {PASSWORD_RULES.map((rule) => {
          const ok = rule.test(value);
          return (
            <Group key={rule.id} gap={6} wrap="nowrap">
              {ok ? (
                <IconCheck size={15} color="var(--mantine-color-teal-7)" />
              ) : (
                <IconX size={15} color="var(--mantine-color-gray-5)" />
              )}
              <Text size="xs" c={ok ? "teal.8" : "dimmed"}>
                {rule.label}
              </Text>
            </Group>
          );
        })}
      </Stack>
      <PasswordInput
        label="Confirmer le mot de passe"
        value={confirm}
        onChange={(e) => onConfirmChange(e.currentTarget.value)}
        autoComplete="new-password"
        error={confirmError}
        required
      />
    </Stack>
  );
}

export function passwordReady(value: string, confirm: string): boolean {
  return PASSWORD_RULES.every((rule) => rule.test(value)) && value === confirm;
}

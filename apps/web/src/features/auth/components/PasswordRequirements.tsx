import { Group, Stack, Text, ThemeIcon } from "@mantine/core";
import { IconCheck } from "../../../components/icons";
import { getPasswordChecks } from "../password";
import type { PasswordChecks } from "../password";

const LABELS: Array<{ key: keyof PasswordChecks; label: string }> = [
  { key: "minLength", label: "Au moins 8 caractères" },
  { key: "lowercase", label: "Une lettre minuscule" },
  { key: "uppercase", label: "Une lettre majuscule" },
  { key: "digit", label: "Un chiffre" },
  { key: "symbol", label: "Un caractère spécial (! ? @ # …)" },
];

export function PasswordRequirements({ value }: { value: string }) {
  const checks = getPasswordChecks(value);

  return (
    <Stack gap={4}>
      {LABELS.map(({ key, label }) => {
        const valid = checks[key];
        return (
          <Group key={key} gap={6} wrap="nowrap">
            <ThemeIcon
              size={16}
              radius="xl"
              variant={valid ? "light" : "transparent"}
              color={valid ? "green" : "gray"}
            >
              <IconCheck size={11} />
            </ThemeIcon>
            <Text size="xs" c={valid ? "green.8" : "dimmed"}>
              {label}
            </Text>
          </Group>
        );
      })}
    </Stack>
  );
}

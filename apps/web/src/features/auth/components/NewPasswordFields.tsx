import { Box, Stack, TextInput } from "@mantine/core";
import { PasswordRequirements } from "./PasswordRequirements";

interface NewPasswordFieldsProps {
  password: string;
  confirmation: string;
  onPasswordChange: (value: string) => void;
  onConfirmationChange: (value: string) => void;
}

export function NewPasswordFields({
  password,
  confirmation,
  onPasswordChange,
  onConfirmationChange,
}: NewPasswordFieldsProps) {
  return (
    <Stack gap="md">
      <div>
        <TextInput
          label="Nouveau mot de passe"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => onPasswordChange(event.currentTarget.value)}
          required
        />
        <Box mt="xs">
          <PasswordRequirements value={password} />
        </Box>
      </div>
      <TextInput
        label="Confirmer le mot de passe"
        type="password"
        autoComplete="new-password"
        value={confirmation}
        onChange={(event) => onConfirmationChange(event.currentTarget.value)}
        required
      />
    </Stack>
  );
}

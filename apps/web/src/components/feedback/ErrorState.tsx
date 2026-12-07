import { Alert, Button, Stack, Text } from "@mantine/core";
import { IconAlert } from "../icons";

interface ErrorStateProps {
  title?: string;
  description?: string;
  message?: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = "Impossible de charger les données",
  description = "Réessayez dans un instant ou contactez le support HOMNET.",
  message,
  onRetry,
}: ErrorStateProps) {
  return (
    <Alert color="red" variant="light" icon={<IconAlert size={20} />} title={title}>
      <Stack gap="sm" align="flex-start">
        <Text size="sm">{message ?? description}</Text>
        {onRetry ? (
          <Button size="xs" variant="light" color="red" onClick={onRetry}>
            Réessayer
          </Button>
        ) : null}
      </Stack>
    </Alert>
  );
}

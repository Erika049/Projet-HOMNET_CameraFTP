import { Alert, Button, Stack, Text, Title } from "@mantine/core";
import { useState } from "react";
import type { FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../../features/auth/AuthContext";
import { AuthLayout } from "../../features/auth/components/AuthLayout";
import { NewPasswordFields } from "../../features/auth/components/NewPasswordFields";
import { isPasswordValid } from "../../features/auth/password";

export function ForcedPasswordChangePage() {
  const { session, completePasswordChange } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!session.requiresPasswordChange) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isPasswordValid(password)) {
      setError("Le mot de passe ne respecte pas toutes les règles de sécurité.");
      return;
    }
    if (password !== confirmation) {
      setError("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setError(null);
    completePasswordChange();
    navigate("/", { replace: true });
  };

  return (
    <AuthLayout>
      <Stack gap="lg">
        <div>
          <Title order={1} style={{ fontSize: 30 }}>
            Changez votre mot de passe
          </Title>
          <Text c="dimmed" mt={4}>
            Votre compte utilise encore un mot de passe temporaire. Pour votre sécurité,
            choisissez un mot de passe personnel avant de continuer.
          </Text>
        </div>

        <Alert color="orange" variant="light">
          Cette étape est obligatoire et ne peut pas être reportée.
        </Alert>

        {error ? (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit}>
          <Stack gap="md">
            <NewPasswordFields
              password={password}
              confirmation={confirmation}
              onPasswordChange={setPassword}
              onConfirmationChange={setConfirmation}
            />
            <Button type="submit" size="md" fullWidth>
              Enregistrer et continuer
            </Button>
          </Stack>
        </form>

        <Text size="xs" c="dimmed" ta="center">
          Compte : {session.profile.displayName} · {session.profile.clientName}
        </Text>
      </Stack>
    </AuthLayout>
  );
}

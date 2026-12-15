import {
  Alert,
  Anchor,
  Button,
  Center,
  Loader,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { IconCheck } from "../../components/icons";
import { AuthLayout } from "../../features/auth/components/AuthLayout";
import { NewPasswordFields } from "../../features/auth/components/NewPasswordFields";
import { RESET_LINK_TTL_MINUTES } from "../../features/auth/constants";
import { isPasswordValid } from "../../features/auth/password";
import { errorMessage } from "../../lib/api-client";
import { isMockModeEnabled } from "../../lib/api/client";
import { authApi } from "../../lib/api/identity";

type PageState = "checking" | "valid" | "invalid" | "done";

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [state, setState] = useState<PageState>(
    token && isMockModeEnabled() ? "valid" : "checking",
  );
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token || isMockModeEnabled()) return;

    let active = true;
    void authApi
      .inspectReset(token)
      .then((result) => {
        if (active) setState(result.valid ? "valid" : "invalid");
      })
      .catch(() => {
        if (active) setState("invalid");
      });
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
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
    setSubmitting(true);
    try {
      if (!isMockModeEnabled()) {
        if (!token) throw new Error("Jeton manquant");
        await authApi.reset(token, password);
      }
      setState("done");
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  if (state === "checking") {
    return (
      <AuthLayout>
        <Center py="xl">
          <Stack align="center" gap="sm">
            <Loader />
            <Text c="dimmed">Vérification du lien…</Text>
          </Stack>
        </Center>
      </AuthLayout>
    );
  }

  if (state === "invalid") {
    return (
      <AuthLayout>
        <Stack gap="lg">
          <Title order={1} style={{ fontSize: 30 }}>
            Lien invalide ou expiré
          </Title>
          <Text c="dimmed">
            Ce lien de réinitialisation n'est plus valable. Les liens envoyés par l'administrateur
            sont valables {RESET_LINK_TTL_MINUTES} minutes et ne peuvent être utilisés qu'une seule
            fois.
          </Text>
          <Text c="dimmed">Contactez le support HOMNET pour recevoir un nouveau lien.</Text>
          <Button component={Link} to="/login" size="md" fullWidth>
            Retour à la connexion
          </Button>
        </Stack>
      </AuthLayout>
    );
  }

  if (state === "done") {
    return (
      <AuthLayout>
        <Stack gap="lg" align="center">
          <ThemeIcon size={64} radius="xl" color="green" variant="light">
            <IconCheck size={32} />
          </ThemeIcon>
          <div>
            <Title order={1} style={{ fontSize: 28 }} ta="center">
              Mot de passe réinitialisé
            </Title>
            <Text c="dimmed" mt={6} ta="center">
              Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.
            </Text>
          </div>
          <Button component={Link} to="/login" size="md" fullWidth>
            Se connecter
          </Button>
        </Stack>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <Stack gap="lg">
        <div>
          <Title order={1} style={{ fontSize: 30 }}>
            Nouveau mot de passe
          </Title>
          <Text c="dimmed" mt={4}>
            Définissez le mot de passe de votre compte Camera FTP.
          </Text>
        </div>

        <Alert color="blue" variant="light">
          Ce lien est valable {RESET_LINK_TTL_MINUTES} minutes. Après validation, le mot de passe
          temporaire envoyé par l'administrateur ne fonctionnera plus.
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
            <Button type="submit" size="md" fullWidth loading={submitting}>
              Enregistrer le mot de passe
            </Button>
          </Stack>
        </form>

        <Anchor component={Link} to="/login" size="sm" ta="center">
          Retour à la connexion
        </Anchor>
      </Stack>
    </AuthLayout>
  );
}

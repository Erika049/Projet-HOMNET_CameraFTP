import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Group,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { IconHelp } from "../../components/icons";
import { authErrorMessage, useAuth } from "../../features/auth/AuthContext";
import { AuthLayout } from "../../features/auth/components/AuthLayout";

export function LoginPage() {
  const { session, startLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [login, setLogin] = useState("client-demo");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (session) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!login.trim()) {
      setError("Saisissez votre identifiant.");
      return;
    }
    if (!password) {
      setError("Saisissez votre mot de passe.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await startLogin(login.trim(), password, remember);
      const from = (location.state as { from?: string } | null)?.from;
      navigate("/otp", { state: { from: from ?? "/" } });
    } catch (submitError) {
      setError(authErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <Stack gap="lg">
        <div>
          <Title order={1} style={{ fontSize: 32 }}>
            Connexion
          </Title>
          <Text c="dimmed" mt={4}>
            Accédez à votre espace Camera FTP.
          </Text>
        </div>

        {error ? (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit}>
          <Stack gap="md">
            <TextInput
              label="Identifiant"
              placeholder="awa.kamga"
              autoComplete="username"
              value={login}
              onChange={(event) => setLogin(event.currentTarget.value)}
              required
            />
            <Stack gap={4}>
              <Group justify="space-between" align="center">
                <Text size="sm" fw={500}>
                  Mot de passe
                </Text>
                <Anchor component={Link} to="/mot-de-passe-oublie" size="xs">
                  Mot de passe oublié ?
                </Anchor>
              </Group>
              <TextInput
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
                aria-label="Mot de passe"
                required
              />
            </Stack>
            <Checkbox
              label="Rester connecté sur cet appareil"
              checked={remember}
              onChange={(event) => setRemember(event.currentTarget.checked)}
            />
            <Button type="submit" size="md" fullWidth loading={submitting}>
              Continuer
            </Button>
          </Stack>
        </form>

        <Alert
          color="blue"
          variant="light"
          icon={<IconHelp size={18} />}
          title="Vérification en deux étapes"
        >
          Un code à 6 chiffres vous sera envoyé par WhatsApp après la saisie du mot de passe.
        </Alert>

        <Text size="xs" c="dimmed" ta="center">
          Pas encore de compte ? Contactez le support HOMNET à support@homnet.cm.
        </Text>
      </Stack>
    </AuthLayout>
  );
}

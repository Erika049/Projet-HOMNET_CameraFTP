import {
  Alert,
  Anchor,
  Button,
  Checkbox,
  Group,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import type { OtpChallengeResponse } from "@camera-ftp/shared";
import { type FormEvent, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AuthLayout } from "../../components/AuthLayout";
import { IconInfo } from "../../components/ui-icons";
import { errorMessage } from "../../lib/api-client";
import { authApi } from "../../lib/api/identity";
import { AUTH_ROUTES, homeFor, useSetSession } from "../../lib/session";
import { OtpCodeStep } from "./OtpCodeStep";

/** Connexion en deux étapes : identifiant et mot de passe, puis code OTP (REC-011). */
export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useSetSession();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [challenge, setChallenge] = useState<OtpChallengeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const notice = (location.state as { notice?: string } | null)?.notice;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      setChallenge(await authApi.login({ login, password, rememberMe }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  function restart() {
    setChallenge(null);
    setPassword("");
  }

  return (
    <AuthLayout>
      {challenge ? (
        <OtpCodeStep
          title="Vérification"
          challenge={challenge}
          submitLabel="Valider"
          onBack={restart}
          onRestart={restart}
          onResend={(channel) => authApi.resendOtp(challenge.challengeId, channel)}
          onVerify={async (code) => {
            const user = await authApi.verifyOtp(challenge.challengeId, code);
            setSession(user);
            const from = (location.state as { from?: string } | null)?.from;
            navigate(
              user.mustChangePassword ? AUTH_ROUTES.CHANGE_PASSWORD : (from ?? homeFor(user)),
              {
                replace: true,
              },
            );
          }}
        />
      ) : (
        <form onSubmit={submit} noValidate>
          <Stack gap="md">
            <div>
              <Title order={2} fz={26}>
                Connexion
              </Title>
              <Text size="sm" c="dimmed" mt={6}>
                Accédez à votre espace Camera FTP.
              </Text>
            </div>
            {notice && (
              <Alert color="teal" variant="light">
                <Text size="sm">{notice}</Text>
              </Alert>
            )}
            <TextInput
              label="Identifiant"
              value={login}
              onChange={(e) => setLogin(e.currentTarget.value)}
              autoComplete="username"
              autoCapitalize="none"
              required
            />
            <div>
              <Group justify="space-between" mb={4}>
                <Text component="label" htmlFor="password" size="sm" fw={500}>
                  Mot de passe
                </Text>
                <Anchor component={Link} to={AUTH_ROUTES.FORGOT_PASSWORD} size="xs" fw={600}>
                  Mot de passe oublié ?
                </Anchor>
              </Group>
              <PasswordInput
                id="password"
                value={password}
                onChange={(e) => setPassword(e.currentTarget.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <Checkbox
              label="Rester connecté sur cet appareil"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.currentTarget.checked)}
            />
            {error && (
              <Text size="sm" c="red.7" role="alert">
                {error}
              </Text>
            )}
            <Button type="submit" size="md" loading={pending} disabled={!login || !password}>
              Continuer
            </Button>
            <Alert
              color="homnet"
              variant="light"
              icon={<IconInfo />}
              title="Vérification en deux étapes"
            >
              <Text size="sm">
                Un code à 6 chiffres vous sera envoyé par WhatsApp après la saisie du mot de passe.
              </Text>
            </Alert>
          </Stack>
        </form>
      )}
    </AuthLayout>
  );
}

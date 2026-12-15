import {
  Alert,
  Anchor,
  Button,
  Group,
  Paper,
  Radio,
  Stack,
  Stepper,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import type { OtpChallengeResponse, OtpChannel } from "@camera-ftp/shared";
import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { AUTH_ROUTES } from "../../lib/session";
import { AuthLayout } from "../../components/AuthLayout";
import { IconCheckCircle, IconChevronLeft } from "../../components/ui-icons";
import { errorMessage } from "../../lib/api-client";
import { authApi } from "../../lib/api/identity";
import { formatDateTime } from "../../lib/identity-format";
import { NewPasswordFields, passwordReady } from "./NewPasswordFields";
import { OtpCodeStep } from "./OtpCodeStep";

/**
 * Mot de passe oublié en 4 étapes (maquettes 12 à 15) : identification, code reçu (10 min),
 * nouveau mot de passe, confirmation. Les autres appareils sont déconnectés.
 */
export function ForgotPasswordPage() {
  const [step, setStep] = useState(0);
  const [identifier, setIdentifier] = useState("");
  const [channel, setChannel] = useState<OtpChannel>("WHATSAPP");
  const [challenge, setChallenge] = useState<OtpChallengeResponse | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [result, setResult] = useState<{
    login: string;
    changedAt: string;
    sessionsClosed: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function requestCode(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      setChallenge(await authApi.forgot(identifier, channel));
      setStep(1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (!token) return;
    setPending(true);
    setError(null);
    try {
      setResult(await authApi.reset(token, password));
      setStep(3);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  function restart() {
    setStep(0);
    setChallenge(null);
    setToken(null);
  }

  return (
    <AuthLayout>
      <Stack gap="lg">
        {step === 0 && (
          <Anchor component={Link} to={AUTH_ROUTES.LOGIN} size="sm" fw={500}>
            <Group gap={4}>
              <IconChevronLeft size={16} /> Retour à la connexion
            </Group>
          </Anchor>
        )}
        <Stepper
          active={step}
          size="xs"
          iconSize={26}
          allowNextStepsSelect={false}
          aria-label="Étapes de la réinitialisation"
        >
          <Stepper.Step label="Identification" />
          <Stepper.Step label="Code reçu" />
          <Stepper.Step label="Nouveau mot de passe" />
          <Stepper.Step label="Terminé" />
        </Stepper>

        {step === 0 && (
          <form onSubmit={requestCode} noValidate>
            <Stack gap="md">
              <div>
                <Title order={2} fz={26}>
                  Mot de passe oublié
                </Title>
                <Text size="sm" c="dimmed" mt={6}>
                  Indiquez votre identifiant. Nous vous enverrons un code pour choisir un nouveau
                  mot de passe.
                </Text>
              </div>
              <TextInput
                label="Identifiant ou e-mail"
                value={identifier}
                onChange={(e) => setIdentifier(e.currentTarget.value)}
                autoComplete="username"
                autoCapitalize="none"
                required
              />
              <Radio.Group
                label="Recevoir le code par"
                value={channel}
                onChange={(v) => setChannel(v as OtpChannel)}
              >
                <Group mt={6}>
                  <Radio value="WHATSAPP" label="WhatsApp" />
                  <Radio value="SMS" label="SMS" />
                </Group>
              </Radio.Group>
              {error && (
                <Text size="sm" c="red.7" role="alert">
                  {error}
                </Text>
              )}
              <Button type="submit" size="md" loading={pending} disabled={!identifier.trim()}>
                Recevoir le code
              </Button>
            </Stack>
          </form>
        )}

        {step === 1 && challenge && (
          <OtpCodeStep
            title="Saisissez le code"
            intro={`Si un compte correspond à ${identifier.trim().toLowerCase()}, un code à 6 chiffres a été envoyé par`}
            challenge={challenge}
            submitLabel="Vérifier le code"
            onBack={restart}
            onRestart={restart}
            onResend={(c) => authApi.forgotResend(challenge.challengeId, c)}
            onVerify={async (code) => {
              const verified = await authApi.forgotVerify(challenge.challengeId, code);
              setToken(verified.token);
              setStep(2);
            }}
          />
        )}

        {step === 2 && (
          <form onSubmit={savePassword} noValidate>
            <Stack gap="md">
              <div>
                <Title order={2} fz={26}>
                  Nouveau mot de passe
                </Title>
                <Text size="sm" c="dimmed" mt={6}>
                  Choisissez un mot de passe que vous n'utilisez sur aucun autre site.
                </Text>
              </div>
              <NewPasswordFields
                value={password}
                confirm={confirm}
                onChange={setPassword}
                onConfirmChange={setConfirm}
                confirmError={
                  confirm && confirm !== password ? "Les deux mots de passe sont différents." : null
                }
              />
              {error && (
                <Text size="sm" c="red.7" role="alert">
                  {error}
                </Text>
              )}
              <Button
                type="submit"
                size="md"
                loading={pending}
                disabled={!passwordReady(password, confirm)}
              >
                Enregistrer le mot de passe
              </Button>
            </Stack>
          </form>
        )}

        {step === 3 && result && <PasswordChangedCard result={result} />}
      </Stack>
    </AuthLayout>
  );
}

export function PasswordChangedCard({
  result,
  title = "Mot de passe modifié",
}: {
  result: { login: string; changedAt: string; sessionsClosed: number };
  title?: string;
}) {
  return (
    <Stack gap="md">
      <Group gap={10}>
        <IconCheckCircle size={28} color="var(--mantine-color-teal-7)" />
        <Title order={2} fz={26}>
          {title}
        </Title>
      </Group>
      <Text size="sm" c="dimmed">
        Votre mot de passe a bien été enregistré. Vous pouvez maintenant vous connecter avec le
        nouveau.
      </Text>
      <Paper withBorder radius="md" p="md" bg="gray.0">
        <Stack gap={8}>
          <Row label="Compte" value={result.login} mono />
          <Row label="Modifié le" value={formatDateTime(result.changedAt).replace(" ", " à ")} />
          <Row
            label="Autres appareils"
            value={result.sessionsClosed > 0 ? "Déconnectés" : "Aucune session ouverte"}
          />
        </Stack>
      </Paper>
      <Button component={Link} to={AUTH_ROUTES.LOGIN} size="md">
        Se connecter
      </Button>
      <Alert color="gray" variant="light">
        <Text size="xs">
          Un message de confirmation vous a été envoyé. Si vous n'êtes pas à l'origine de ce
          changement, contactez le support HOMNET.
        </Text>
      </Alert>
    </Stack>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <Group justify="space-between">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} ff={mono ? "monospace" : undefined}>
        {value}
      </Text>
    </Group>
  );
}

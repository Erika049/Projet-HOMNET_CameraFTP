import {
  Alert,
  Anchor,
  Box,
  Button,
  Group,
  Radio,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { IconCheck, IconHelp } from "../../components/icons";
import { AuthLayout } from "../../features/auth/components/AuthLayout";
import { NewPasswordFields } from "../../features/auth/components/NewPasswordFields";
import {
  MOCK_OTP_CODE,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_DELAY_SECONDS,
  OTP_TTL_SECONDS,
} from "../../features/auth/constants";
import { isPasswordValid } from "../../features/auth/password";
import { formatClock } from "../../features/auth/time";
import { ApiError, errorMessage } from "../../lib/api-client";
import { isMockModeEnabled } from "../../lib/api/client";
import { authApi } from "../../lib/api/identity";

type Step = "identify" | "code" | "password" | "done";
type RecoveryChannel = "whatsapp" | "sms";

const STEP_ORDER: Step[] = ["identify", "code", "password", "done"];
const STEP_LABELS: Record<Step, string> = {
  identify: "Identification",
  code: "Code reçu",
  password: "Nouveau mot de passe",
  done: "Terminé",
};
const CHANNEL_LABELS: Record<RecoveryChannel, string> = {
  whatsapp: "WhatsApp",
  sms: "SMS",
};

function StepProgress({ active }: { active: number }) {
  const labels = STEP_ORDER.map((step) => STEP_LABELS[step]);

  return (
    <Group gap={6} wrap="nowrap" align="flex-start">
      {labels.map((label, index) => (
        <Box key={label} style={{ flex: 1 }}>
          <Box
            h={4}
            style={{
              borderRadius: 2,
              background:
                index <= active ? "var(--mantine-color-blue-6)" : "var(--mantine-color-gray-2)",
            }}
          />
          <Text size="xs" c={index <= active ? "blue.7" : "dimmed"} mt={6}>
            {label}
          </Text>
        </Box>
      ))}
    </Group>
  );
}

export function ForgotPasswordPage() {
  const [step, setStep] = useState<Step>("identify");
  const [identifier, setIdentifier] = useState("");
  const [channel, setChannel] = useState<RecoveryChannel>("whatsapp");
  const [code, setCode] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [destination, setDestination] = useState<string | null>(null);
  const [attemptsLeft, setAttemptsLeft] = useState(OTP_MAX_ATTEMPTS);
  const [expiresAt, setExpiresAt] = useState(() => Date.now() + OTP_TTL_SECONDS * 1000);
  const [resendAt, setResendAt] = useState(() => Date.now() + OTP_RESEND_DELAY_SECONDS * 1000);
  const [now, setNow] = useState(() => Date.now());
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const timer = globalThis.setInterval(() => setNow(Date.now()), 1000);
    return () => globalThis.clearInterval(timer);
  }, []);

  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const resendRemaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const activeStep = STEP_ORDER.indexOf(step);
  const channelLabel = CHANNEL_LABELS[channel];

  const applyChallenge = (challenge: {
    challengeId: string;
    expiresAt: string;
    resendAvailableAt: string;
    attemptsRemaining: number;
    maskedPhone?: string;
  }) => {
    setChallengeId(challenge.challengeId);
    setExpiresAt(Date.parse(challenge.expiresAt));
    setResendAt(Date.parse(challenge.resendAvailableAt));
    setAttemptsLeft(challenge.attemptsRemaining);
    if (challenge.maskedPhone) setDestination(challenge.maskedPhone);
    setCode("");
    setError(null);
  };

  const resetOtp = () => {
    setExpiresAt(Date.now() + OTP_TTL_SECONDS * 1000);
    setResendAt(Date.now() + OTP_RESEND_DELAY_SECONDS * 1000);
    setAttemptsLeft(OTP_MAX_ATTEMPTS);
    setCode("");
    setError(null);
  };

  const handleIdentify = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!identifier.trim()) {
      setError("Saisissez votre identifiant ou votre adresse e-mail.");
      return;
    }

    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      if (isMockModeEnabled()) {
        resetOtp();
        setChallengeId("00000000-0000-4000-8000-000000000000");
        setDestination("+237 6 •• •• •• 42");
      } else {
        const challenge = await authApi.forgot(
          identifier.trim(),
          channel.toUpperCase() as "WHATSAPP" | "SMS",
        );
        applyChallenge(challenge);
      }
      setStep("code");
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (remaining <= 0) {
      setError("Le code a expiré. Demandez un nouveau code.");
      return;
    }
    if (attemptsLeft <= 0) {
      setError("Trop de tentatives incorrectes. Demandez un nouveau code.");
      return;
    }
    if (code.length !== 6) {
      setError("Saisissez les 6 chiffres du code de vérification.");
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      if (isMockModeEnabled()) {
        if (code !== MOCK_OTP_CODE) {
          const left = Math.max(0, attemptsLeft - 1);
          setAttemptsLeft(left);
          setError(
            left > 0
              ? `Code incorrect. Il vous reste ${left} tentative${left > 1 ? "s" : ""}.`
              : "Trop de tentatives incorrectes. Demandez un nouveau code.",
          );
          return;
        }
        setResetToken("mock-reset-token");
      } else {
        if (!challengeId) throw new Error("Challenge manquant");
        const result = await authApi.forgotVerify(challengeId, code);
        setResetToken(result.token);
      }
      setInfo(null);
      setStep("password");
    } catch (submitError) {
      if (submitError instanceof ApiError) {
        const details = submitError.details as { attemptsRemaining?: number } | null;
        if (typeof details?.attemptsRemaining === "number") {
          setAttemptsLeft(details.attemptsRemaining);
        }
      }
      setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resendRemaining > 0) return;
    setError(null);
    setSubmitting(true);
    try {
      if (isMockModeEnabled()) {
        resetOtp();
      } else {
        if (!challengeId) throw new Error("Challenge manquant");
        const challenge = await authApi.forgotResend(
          challengeId,
          channel.toUpperCase() as "WHATSAPP" | "SMS",
        );
        applyChallenge(challenge);
      }
      setInfo(`Un nouveau code a été envoyé par ${channelLabel}.`);
    } catch (resendError) {
      setError(errorMessage(resendError));
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangeChannel = () => {
    setStep("identify");
    setChallengeId(null);
    setResetToken(null);
    setError(null);
    setInfo(null);
  };

  const handlePassword = async (event: FormEvent<HTMLFormElement>) => {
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
        if (!resetToken) throw new Error("Jeton de réinitialisation manquant");
        await authApi.reset(resetToken, password);
      }
      setStep("done");
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <Stack gap="lg">
        <StepProgress active={activeStep} />

        {step !== "done" ? (
          <Anchor component={Link} to="/login" size="sm">
            ← Retour à la connexion
          </Anchor>
        ) : null}

        {error ? (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        ) : null}
        {info ? (
          <Alert color="green" variant="light">
            {info}
          </Alert>
        ) : null}

        {step === "identify" ? (
          <>
            <div>
              <Title order={1} style={{ fontSize: 32 }}>
                Mot de passe oublié
              </Title>
              <Text c="dimmed" mt={4}>
                Indiquez votre identifiant. Nous vous enverrons un code pour choisir un nouveau mot
                de passe.
              </Text>
            </div>
            <form onSubmit={handleIdentify}>
              <Stack gap="md">
                <TextInput
                  label="Identifiant ou e-mail"
                  placeholder="client-demo"
                  autoComplete="username"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.currentTarget.value)}
                  required
                />
                <Radio.Group
                  value={channel}
                  onChange={(value) => {
                    if (value === "whatsapp" || value === "sms") {
                      setChannel(value);
                    }
                  }}
                  label="Recevoir le code par"
                >
                  <Stack gap="xs" mt="xs">
                    <Radio
                      value="whatsapp"
                      label="WhatsApp"
                      description="Au numéro associé à votre compte"
                    />
                    <Radio
                      value="sms"
                      label="SMS"
                      description="Au même numéro, si WhatsApp n'est pas disponible"
                    />
                  </Stack>
                </Radio.Group>
                <Alert color="gray" variant="light" icon={<IconHelp size={18} />}>
                  Par sécurité, le même message s'affiche que l'identifiant existe ou non.
                </Alert>
                <Button type="submit" size="md" fullWidth loading={submitting}>
                  Envoyer le code
                </Button>
              </Stack>
            </form>
          </>
        ) : null}

        {step === "code" ? (
          <>
            <div>
              <Title order={1} style={{ fontSize: 32 }}>
                Saisissez le code
              </Title>
              <Text c="dimmed" mt={4}>
                Si un compte correspond à {identifier}, un code à 6 chiffres a été envoyé par{" "}
                {channelLabel}
                {destination ? ` au ${destination}` : ""}.
              </Text>
            </div>
            {isMockModeEnabled() ? (
              <Alert color="gray" variant="light" title="Mode démonstration">
                Utilisez le code {MOCK_OTP_CODE} pour continuer.
              </Alert>
            ) : null}
            <form onSubmit={handleCode}>
              <Stack gap="md">
                <TextInput
                  label="Code de vérification"
                  placeholder="123456"
                  inputMode="numeric"
                  maxLength={6}
                  value={code}
                  onChange={(event) =>
                    setCode(event.currentTarget.value.replace(/\D/g, "").slice(0, 6))
                  }
                  required
                />
                <Group justify="space-between">
                  <Text size="sm" c="dimmed">
                    Code valable encore {formatClock(remaining)}
                  </Text>
                  <Text size="sm" c="dimmed">
                    Tentatives restantes : {attemptsLeft}
                  </Text>
                </Group>
                <Button type="submit" size="md" fullWidth loading={submitting}>
                  Vérifier le code
                </Button>
              </Stack>
            </form>
            <Stack gap="xs">
              <Button
                variant="subtle"
                onClick={() => void handleResend()}
                disabled={resendRemaining > 0 || submitting}
              >
                {resendRemaining > 0
                  ? `Renvoyer le code (dans ${resendRemaining} s)`
                  : "Renvoyer le code"}
              </Button>
              <Button variant="default" onClick={handleChangeChannel} disabled={submitting}>
                Choisir un autre moyen de réception
              </Button>
            </Stack>
          </>
        ) : null}

        {step === "password" ? (
          <>
            <div>
              <Title order={1} style={{ fontSize: 32 }}>
                Nouveau mot de passe
              </Title>
              <Text c="dimmed" mt={4}>
                Choisissez un mot de passe que vous n'utilisez sur aucun autre site.
              </Text>
            </div>
            <form onSubmit={handlePassword}>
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
          </>
        ) : null}

        {step === "done" ? (
          <Stack gap="lg" align="center">
            <ThemeIcon size={64} radius="xl" color="green" variant="light">
              <IconCheck size={32} />
            </ThemeIcon>
            <div>
              <Title order={1} style={{ fontSize: 28 }} ta="center">
                Mot de passe modifié
              </Title>
              <Text c="dimmed" mt={6} ta="center">
                Votre nouveau mot de passe est actif. Connectez-vous avec celui-ci pour accéder à
                votre espace.
              </Text>
            </div>
            <Button component={Link} to="/login" size="md" fullWidth>
              Se connecter
            </Button>
          </Stack>
        ) : null}
      </Stack>
    </AuthLayout>
  );
}

import { Alert, Anchor, Button, Group, Stack, Text, TextInput, Title } from "@mantine/core";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { IconHelp } from "../../components/icons";
import { authErrorMessage, useAuth } from "../../features/auth/AuthContext";
import { AuthLayout } from "../../features/auth/components/AuthLayout";
import {
  MOCK_OTP_CODE,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_DELAY_SECONDS,
  OTP_TTL_SECONDS,
} from "../../features/auth/constants";
import { formatClock } from "../../features/auth/time";
import { ApiError } from "../../lib/api-client";
import { isMockModeEnabled } from "../../lib/api/client";

export function OtpPage() {
  const { pendingLogin, signIn, switchChannel } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [code, setCode] = useState("");
  const [attemptsLeft, setAttemptsLeft] = useState(
    pendingLogin?.attemptsRemaining ?? OTP_MAX_ATTEMPTS,
  );
  const [expiresAt, setExpiresAt] = useState(() =>
    pendingLogin?.expiresAt
      ? Date.parse(pendingLogin.expiresAt)
      : Date.now() + OTP_TTL_SECONDS * 1000,
  );
  const [resendAt, setResendAt] = useState(() =>
    pendingLogin?.resendAvailableAt
      ? Date.parse(pendingLogin.resendAvailableAt)
      : Date.now() + OTP_RESEND_DELAY_SECONDS * 1000,
  );
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const timer = globalThis.setInterval(() => setNow(Date.now()), 1000);
    return () => globalThis.clearInterval(timer);
  }, []);

  if (!pendingLogin) {
    return <Navigate to="/login" replace />;
  }

  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const resendRemaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const channelLabel = pendingLogin.channel === "whatsapp" ? "WhatsApp" : "SMS";

  const resetCodeLifetime = () => {
    setExpiresAt(Date.now() + OTP_TTL_SECONDS * 1000);
    setResendAt(Date.now() + OTP_RESEND_DELAY_SECONDS * 1000);
    setAttemptsLeft(OTP_MAX_ATTEMPTS);
    setCode("");
    setError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (remaining <= 0) {
      setError("Le code a expiré. Demandez un nouveau code.");
      return;
    }
    if (attemptsLeft <= 0) {
      setError("Trop de tentatives incorrectes. Demandez un nouveau code ou contactez le support.");
      return;
    }
    if (code.length !== 6) {
      setError("Saisissez les 6 chiffres du code de vérification.");
      return;
    }
    if (isMockModeEnabled() && code !== MOCK_OTP_CODE) {
      const left = Math.max(0, attemptsLeft - 1);
      setAttemptsLeft(left);
      setError(
        left > 0
          ? `Code incorrect. Il vous reste ${left} tentative${left > 1 ? "s" : ""}.`
          : "Trop de tentatives incorrectes. Demandez un nouveau code.",
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await signIn(code);
      const from = (location.state as { from?: string } | null)?.from ?? "/";
      navigate(from, { replace: true });
    } catch (submitError) {
      if (submitError instanceof ApiError) {
        const details = submitError.details as { attemptsRemaining?: number } | null;
        if (typeof details?.attemptsRemaining === "number") {
          setAttemptsLeft(details.attemptsRemaining);
        }
      }
      setError(authErrorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (resendRemaining > 0) return;
    setError(null);
    try {
      await switchChannel(pendingLogin.channel);
      resetCodeLifetime();
      setInfo(`Un nouveau code a été envoyé par ${channelLabel}.`);
    } catch (resendError) {
      setError(authErrorMessage(resendError));
    }
  };

  const handleSmsFallback = async () => {
    if (pendingLogin.channel === "sms") return;
    setError(null);
    try {
      await switchChannel("sms");
      resetCodeLifetime();
      setInfo("Un code a été envoyé par SMS.");
    } catch (fallbackError) {
      setError(authErrorMessage(fallbackError));
    }
  };

  return (
    <AuthLayout>
      <Stack gap="lg">
        <div>
          <Title order={1} style={{ fontSize: 32 }}>
            Vérification
          </Title>
          <Text c="dimmed" mt={4}>
            Saisissez le code à 6 chiffres envoyé par {channelLabel} au {pendingLogin.destination}.
          </Text>
        </div>

        <Anchor component={Link} to="/login" size="sm">
          ← Retour à la connexion
        </Anchor>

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
        {isMockModeEnabled() ? (
          <Alert
            color="gray"
            variant="light"
            icon={<IconHelp size={18} />}
            title="Mode démonstration"
          >
            Utilisez le code {MOCK_OTP_CODE} pour valider la connexion.
          </Alert>
        ) : null}

        <form onSubmit={handleSubmit}>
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
              Valider
            </Button>
          </Stack>
        </form>

        <Stack gap="xs">
          <Button variant="subtle" onClick={handleResend} disabled={resendRemaining > 0}>
            {resendRemaining > 0
              ? `Renvoyer le code (dans ${resendRemaining} s)`
              : "Renvoyer le code"}
          </Button>
          <Button
            variant="default"
            onClick={handleSmsFallback}
            disabled={pendingLogin.channel === "sms"}
          >
            Recevoir le code par SMS
          </Button>
        </Stack>

        <Text size="xs" c="dimmed" ta="center">
          Vous ne recevez rien ? Après l'envoi par SMS, contactez le support HOMNET au +237 6 90 00
          00 00 pour récupérer l'accès à votre compte.
        </Text>
      </Stack>
    </AuthLayout>
  );
}

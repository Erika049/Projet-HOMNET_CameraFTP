import {
  Alert,
  Anchor,
  Button,
  Group,
  PinInput,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import type { OtpChallengeResponse, OtpChannel } from "@camera-ftp/shared";
import { useEffect, useState } from "react";
import { IconChevronLeft, IconInfo, IconMessage } from "../../components/ui-icons";
import { ApiError, errorMessage } from "../../lib/api-client";
import { mmss, secondsUntil } from "../../lib/identity-format";

const CHANNEL: Record<OtpChannel, string> = { WHATSAPP: "WhatsApp", SMS: "SMS" };

interface Props {
  title: string;
  intro?: string;
  challenge: OtpChallengeResponse;
  submitLabel: string;
  onBack: () => void;
  onVerify: (code: string) => Promise<void>;
  onResend: (channel?: OtpChannel) => Promise<OtpChallengeResponse>;
  /** Codes épuisés ou expirés : il faut recommencer depuis le début. */
  onRestart: () => void;
}

/**
 * Saisie d'un code à 6 chiffres (maquettes « Vérification » et « Saisissez le code ») :
 * compte à rebours, tentatives restantes, renvoi après le délai et repli SMS.
 */
export function OtpCodeStep({
  title,
  intro,
  challenge: initial,
  submitLabel,
  onBack,
  onVerify,
  onResend,
  onRestart,
}: Props) {
  const [challenge, setChallenge] = useState(initial);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    initial.fellBackToSms ? "WhatsApp est indisponible : le code vous a été envoyé par SMS." : null,
  );
  const [dead, setDead] = useState(false);
  const [pending, setPending] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const remaining = secondsUntil(challenge.expiresAt, now);
  const resendIn = secondsUntil(challenge.resendAvailableAt, now);
  const expired = remaining === 0;

  async function submit(value = code) {
    if (value.length !== 6 || pending) return;
    setPending(true);
    setError(null);
    try {
      await onVerify(value);
    } catch (e) {
      if (e instanceof ApiError && e.code === "OTP_INVALID") {
        const left = (e.details as { attemptsRemaining?: number } | null)?.attemptsRemaining ?? 0;
        setChallenge((c) => ({ ...c, attemptsRemaining: left }));
      }
      if (e instanceof ApiError && ["OTP_EXHAUSTED", "OTP_EXPIRED"].includes(e.code)) setDead(true);
      setError(errorMessage(e));
      setCode("");
    } finally {
      setPending(false);
    }
  }

  async function resend(channel?: OtpChannel) {
    setError(null);
    try {
      const next = await onResend(channel);
      setChallenge(next);
      setCode("");
      setNotice(`Un nouveau code a été envoyé par ${CHANNEL[next.channel]}.`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "OTP_EXPIRED") setDead(true);
      setError(errorMessage(e));
    }
  }

  return (
    <Stack gap="md">
      <UnstyledButton onClick={onBack} c="homnet.6" fz="sm" fw={500} w="fit-content">
        <Group gap={4}>
          <IconChevronLeft size={16} /> Retour
        </Group>
      </UnstyledButton>
      <div>
        <Title order={2} fz={26}>
          {title}
        </Title>
        <Text size="sm" c="dimmed" mt={6}>
          {intro ? `${intro} ` : "Saisissez le code à 6 chiffres envoyé par "}
          <Text span fw={600} c="dark">
            {CHANNEL[challenge.channel]}
          </Text>{" "}
          au {challenge.maskedPhone}.
        </Text>
      </div>

      {challenge.devCode && (
        <Alert color="orange" variant="light" p="xs">
          <Text size="sm" fw={600}>
            Mode développement - code OTP : {challenge.devCode}
          </Text>
        </Alert>
      )}

      {notice && !error && (
        <Alert color="homnet" variant="light" p="xs">
          <Text size="sm">{notice}</Text>
        </Alert>
      )}

      <PinInput
        length={6}
        type="number"
        oneTimeCode
        size="xl"
        value={code}
        onChange={setCode}
        onComplete={(v) => void submit(v)}
        error={!!error}
        disabled={dead || expired}
        aria-label="Code de vérification à 6 chiffres"
        placeholder=""
        gap="sm"
        styles={{ input: { fontWeight: 600 } }}
      />

      {error && (
        <Text size="sm" c="red.7" role="alert">
          {error}
        </Text>
      )}

      <Group justify="space-between">
        <Text size="xs" c={remaining < 60 ? "red.7" : "dimmed"}>
          {expired ? (
            "Code expiré"
          ) : (
            <>
              Code valable encore <b>{mmss(remaining)}</b>
            </>
          )}
        </Text>
        <Text size="xs" c="dimmed">
          Tentatives restantes : <b>{challenge.attemptsRemaining}</b>
        </Text>
      </Group>

      {dead || expired ? (
        <Button size="md" onClick={onRestart}>
          Recommencer
        </Button>
      ) : (
        <Button
          size="md"
          onClick={() => void submit()}
          loading={pending}
          disabled={code.length !== 6}
        >
          {submitLabel}
        </Button>
      )}

      {!dead && !expired && (
        <Group justify="space-between">
          {resendIn > 0 ? (
            <Text size="sm" c="dimmed">
              Renvoyer le code (dans {resendIn} s)
            </Text>
          ) : (
            <Anchor component="button" type="button" size="sm" onClick={() => void resend()}>
              Renvoyer le code
            </Anchor>
          )}
          {challenge.channel === "WHATSAPP" && (
            <Anchor
              component="button"
              type="button"
              size="sm"
              fw={500}
              onClick={() => void resend("SMS")}
              disabled={resendIn > 0}
              c={resendIn > 0 ? "dimmed" : undefined}
              title={resendIn > 0 ? `Disponible dans ${resendIn} s` : undefined}
            >
              <Group gap={4} component="span">
                <IconMessage size={15} /> Recevoir par SMS
              </Group>
            </Anchor>
          )}
        </Group>
      )}

      <Alert color="homnet" variant="light" icon={<IconInfo />} title="Vous ne recevez rien ?">
        <Text size="sm">
          Après l'envoi par SMS, contactez le support HOMNET pour récupérer l'accès à votre compte.
        </Text>
      </Alert>
    </Stack>
  );
}

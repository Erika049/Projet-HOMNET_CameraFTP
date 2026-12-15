import { Alert, Button, Loader, Stack, Text, Title } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AUTH_ROUTES } from "../../lib/session";
import { AuthLayout } from "../../components/AuthLayout";
import { errorMessage } from "../../lib/api-client";
import { authApi } from "../../lib/api/identity";
import { formatDateTime } from "../../lib/identity-format";
import { PasswordChangedCard } from "./ForgotPasswordPage";
import { NewPasswordFields, passwordReady } from "./NewPasswordFields";

/**
 * Lien reçu par WhatsApp ou e-mail : activation d'un nouveau compte (72 h) ou réinitialisation
 * lancée par HOMNET (30 min, usage unique).
 */
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const info = useQuery({
    queryKey: ["reset-token", token],
    queryFn: () => authApi.inspectReset(token),
    enabled: token.length > 0,
    retry: false,
  });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{
    login: string;
    changedAt: string;
    sessionsClosed: number;
  } | null>(null);
  const activation = info.data?.kind === "ACTIVATION";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      setResult(await authApi.reset(token, password));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthLayout>
      {result ? (
        <PasswordChangedCard
          result={result}
          title={activation ? "Compte activé" : "Mot de passe modifié"}
        />
      ) : info.isLoading ? (
        <Loader />
      ) : !info.data?.valid ? (
        <Stack gap="md">
          <Title order={2} fz={26}>
            Lien expiré
          </Title>
          <Alert color="orange" variant="light">
            <Text size="sm">
              Ce lien n'est plus valable : il a déjà été utilisé ou sa durée de validité est
              dépassée. Demandez un nouveau code ou contactez le support HOMNET.
            </Text>
          </Alert>
          <Button component={Link} to={AUTH_ROUTES.FORGOT_PASSWORD} size="md">
            Mot de passe oublié
          </Button>
        </Stack>
      ) : (
        <form onSubmit={submit} noValidate>
          <Stack gap="md">
            <div>
              <Title order={2} fz={26}>
                {activation ? "Activez votre compte" : "Nouveau mot de passe"}
              </Title>
              <Text size="sm" c="dimmed" mt={6}>
                Compte{" "}
                <Text span ff="monospace" fw={600} c="dark">
                  {info.data.login}
                </Text>
                .{" "}
                {activation
                  ? "Choisissez le mot de passe de votre espace Camera FTP."
                  : "Choisissez un mot de passe que vous n'utilisez sur aucun autre site."}
              </Text>
              <Text size="xs" c="dimmed" mt={4}>
                Lien valable jusqu'au {formatDateTime(info.data.expiresAt).replace(" ", " à ")}.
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
              {activation ? "Activer mon compte" : "Enregistrer le mot de passe"}
            </Button>
          </Stack>
        </form>
      )}
    </AuthLayout>
  );
}

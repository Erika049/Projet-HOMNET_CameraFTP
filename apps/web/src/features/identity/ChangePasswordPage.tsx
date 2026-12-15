import { Alert, Button, PasswordInput, Stack, Text, Title } from "@mantine/core";
import { type FormEvent, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthLayout } from "../../components/AuthLayout";
import { IconLock } from "../../components/ui-icons";
import { errorMessage } from "../../lib/api-client";
import { authApi } from "../../lib/api/identity";
import { AUTH_ROUTES, homeFor, useSession, useSetSession } from "../../lib/session";
import { NewPasswordFields, passwordReady } from "./NewPasswordFields";

/** Changement obligatoire après un mot de passe temporaire remis par HOMNET (IAM-06). */
export function ChangePasswordPage() {
  const session = useSession();
  const setSession = useSetSession();
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (session.isSuccess && !session.data) return <Navigate to={AUTH_ROUTES.LOGIN} replace />;
  const temporary = session.data?.mustChangePassword !== false;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const user = await authApi.changePassword(current, password);
      setSession(user);
      navigate(homeFor(user), { replace: true });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthLayout>
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <div>
            <Title order={2} fz={26}>
              Choisissez votre mot de passe
            </Title>
            <Text size="sm" c="dimmed" mt={6}>
              Vous vous êtes connecté avec un mot de passe temporaire. Remplacez-le pour accéder à
              votre espace.
            </Text>
          </div>
          {session.data?.mustChangePassword === false && (
            <Alert color="homnet" variant="light" icon={<IconLock />}>
              <Text size="sm">
                Changement volontaire : vos autres appareils seront déconnectés.
              </Text>
            </Alert>
          )}
          <PasswordInput
            label="Mot de passe temporaire"
            value={current}
            onChange={(e) => setCurrent(e.currentTarget.value)}
            autoComplete="current-password"
            required
          />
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
            disabled={!current || !passwordReady(password, confirm)}
          >
            Enregistrer et continuer
          </Button>
        </Stack>
      </form>
    </AuthLayout>
  );
}

import { Alert, Button, Group, Modal, SimpleGrid, Stack, Text, TextInput } from "@mantine/core";
import { clientCreateSchema } from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { IconInfo } from "../../../components/ui-icons";
import { ApiError, errorMessage } from "../../../lib/api-client";
import { consoleApi } from "../../../lib/api/console";
import { clientsApi } from "../../../lib/api/identity";
import { PlanSelect } from "./PlanSelect";
import {
  SubscriptionTermsFields,
  type TermsState,
  initialTerms,
  termsFieldOfError,
  termsPayload,
} from "./SubscriptionTermsFields";

const EMPTY = {
  companyName: "",
  contactName: "",
  email: "",
  phone: "",
  login: "",
  planId: "",
  address: "",
};
type Form = typeof EMPTY;
type Errors = Partial<Record<keyof Form | keyof TermsState, string>>;

/** Fenêtre « Nouveau client » (IAM-02) : espace isolé créé et accès envoyés automatiquement. */
export function ClientCreateModal({
  opened,
  onClose,
  onCreated,
}: {
  opened: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(EMPTY);
  const [terms, setTerms] = useState<TermsState>(initialTerms);
  const [errors, setErrors] = useState<Errors>({});
  const plans = useQuery({ queryKey: ["admin", "plans"], queryFn: consoleApi.plans });
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: clientsApi.create,
    onSuccess: async (client) => {
      await queryClient.invalidateQueries({ queryKey: ["clients"] });
      setForm(EMPTY);
      setTerms(initialTerms());
      onClose();
      onCreated(client.id);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === "LOGIN_TAKEN") setErrors({ login: e.message });
      else if (e instanceof ApiError && e.code === "PLAN_UNAVAILABLE")
        setErrors({ planId: e.message });
      else if (e instanceof ApiError && termsFieldOfError(e.code))
        setErrors({ [termsFieldOfError(e.code) as keyof TermsState]: e.message });
      else if (e instanceof ApiError && e.code === "VALIDATION_ERROR") setErrors(fieldErrors(e));
      else setError(errorMessage(e));
    },
  });

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.currentTarget.value;
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const payload = {
      ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || undefined])),
      ...termsPayload(terms, { start: true, duration: true }),
    };
    const parsed = clientCreateSchema.safeParse(payload);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues)
        next[issue.path[0] as keyof Errors] ??= issue.message;
      setErrors(next);
      return;
    }
    create.mutate(parsed.data);
  }

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={700} size="lg">
          Nouveau client
        </Text>
      }
      size="lg"
      radius="lg"
      centered
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <TextInput
              label="Raison sociale"
              required
              value={form.companyName}
              onChange={set("companyName")}
              error={errors.companyName}
              data-autofocus
            />
            <TextInput
              label="Contact"
              value={form.contactName}
              onChange={set("contactName")}
              error={errors.contactName}
            />
            <TextInput
              label="E-mail"
              required
              type="email"
              value={form.email}
              onChange={set("email")}
              error={errors.email}
            />
            <TextInput
              label="Téléphone WhatsApp"
              required
              placeholder="+237 6 99 12 34 56"
              value={form.phone}
              onChange={set("phone")}
              error={errors.phone}
            />
            <TextInput
              label="Identifiant de connexion"
              required
              description="Doit être unique"
              inputWrapperOrder={["label", "input", "description", "error"]}
              value={form.login}
              onChange={set("login")}
              error={errors.login}
              autoCapitalize="none"
            />
            <PlanSelect
              label="Offre"
              required
              description="Abonnement ouvert dès la création"
              inputWrapperOrder={["label", "input", "description", "error"]}
              value={form.planId || null}
              onChange={(planId) => {
                setForm((f) => ({ ...f, planId: planId ?? "" }));
                setTerms((t) => ({ ...t, durationDays: undefined }));
                setErrors((er) => ({ ...er, planId: undefined }));
              }}
              error={errors.planId}
            />
          </SimpleGrid>
          <SubscriptionTermsFields
            value={terms}
            onChange={(next) => {
              setTerms(next);
              setErrors((er) => ({
                ...er,
                startsOn: undefined,
                durationDays: undefined,
                priceAmount: undefined,
              }));
            }}
            plan={plans.data?.find((p) => p.id === form.planId)}
            errors={errors}
          />
          <TextInput
            label="Adresse"
            value={form.address}
            onChange={set("address")}
            error={errors.address}
          />
          <Alert
            color="homnet"
            variant="light"
            icon={<IconInfo />}
            title="Espace isolé créé automatiquement"
          >
            <Text size="sm">
              Le client reçoit ses accès par e-mail et WhatsApp : un lien personnel (72 h) pour
              choisir son mot de passe.
            </Text>
          </Alert>
          {error && (
            <Text size="sm" c="red.7" role="alert">
              {error}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={create.isPending}>
              Créer le client
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function fieldErrors(e: ApiError): Errors {
  const fields =
    (e.details as { fields?: { field: string; message: string }[] } | null)?.fields ?? [];
  return Object.fromEntries(fields.map((f) => [f.field, f.message]));
}

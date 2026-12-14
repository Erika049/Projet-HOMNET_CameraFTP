import {
  Button,
  Group,
  Modal,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import {
  ROLE_LABELS,
  STAFF_ROLE_VALUES,
  staffCreateSchema,
  type StaffMember,
  type UserRole,
} from "@camera-ftp/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { StatusPill } from "../../../components/StatusPill";
import { IconPlus } from "../../../components/ui-icons";
import { errorMessage } from "../../../lib/api-client";
import { staffApi } from "../../../lib/api/identity";
import { formatDateTime, formatPhone } from "../../../lib/identity-format";
import { useSession } from "../../../lib/session";

const ROLE_OPTIONS = STAFF_ROLE_VALUES.map((value) => ({ value, label: ROLE_LABELS[value] }));

const SETTINGS_TABS = [
  { value: "general", label: "Général" },
  { value: "notifications", label: "Notifications" },
  { value: "security", label: "Sécurité" },
  { value: "retention", label: "Conservation" },
  { value: "team", label: "Équipe HOMNET" },
];

/** Paramètres › Équipe HOMNET (IAM-01) : comptes et profils de l'équipe, super-administrateur seulement. */
export function StaffPage() {
  const { data: me } = useSession();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const staff = useQuery({ queryKey: ["staff"], queryFn: staffApi.list });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["staff"] });
  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: UserRole }) =>
      staffApi.update(id, { role: role as never }),
    onSuccess: invalidate,
  });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) => staffApi.setActive(id, active),
    onSuccess: invalidate,
  });
  const error = changeRole.error ?? toggle.error;

  return (
    <Stack gap="lg">
      <div>
        <Title order={1} fz={24} fw={700}>
          Paramètres
        </Title>
        <Text size="sm" c="#94A3B8">
          Réglages généraux de la plateforme Camera FTP
        </Text>
      </div>

      <div style={{ display: "flex", gap: 24, borderBottom: "1px solid #E2E8F0" }}>
        {SETTINGS_TABS.map((t) => {
          const active = t.value === "team";
          const disabled = !active;
          return (
            <UnstyledButton
              key={t.value}
              disabled={disabled}
              title={disabled ? "Bientôt disponible" : undefined}
              style={{
                padding: "12px 4px",
                fontSize: 13,
                fontWeight: active ? 600 : 500,
                color: active ? "#2563EB" : "#94A3B8",
                borderBottom: active ? "2px solid #2563EB" : "2px solid transparent",
                marginBottom: -1,
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.6 : 1,
              }}
            >
              {t.label}
            </UnstyledButton>
          );
        })}
      </div>

      <Group justify="space-between" align="flex-end">
        <Text size="sm" c="#94A3B8">
          Chaque membre reçoit un lien d'activation par e-mail et se connecte avec un code OTP.
        </Text>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setCreating(true)}>
          Ajouter un membre
        </Button>
      </Group>
      {error && (
        <Text size="sm" c="red.7" role="alert">
          {errorMessage(error)}
        </Text>
      )}

      <Paper
        withBorder
        radius={10}
        style={{ borderColor: "#E2E8F0", overflow: "hidden" }}
      >
        <Table.ScrollContainer minWidth={760}>
          <Table
            verticalSpacing={0}
            highlightOnHover
            styles={{
              thead: { backgroundColor: "#F8FAFC" },
              th: {
                padding: "12px 20px",
                fontSize: 11,
                textTransform: "uppercase",
                color: "#94A3B8",
                fontWeight: 600,
                letterSpacing: "0.5px",
                borderBottom: "1px solid #E2E8F0",
              },
              td: {
                padding: "16px 20px",
                fontSize: 13,
                borderBottom: "1px solid #E2E8F0",
                verticalAlign: "middle",
              },
              tbody: {
                "tr:last-child td": { borderBottom: "none" },
              },
            }}
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Membre</Table.Th>
                <Table.Th>Profil</Table.Th>
                <Table.Th>Téléphone</Table.Th>
                <Table.Th>Dernière connexion</Table.Th>
                <Table.Th>État</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {staff.data?.map((m) => (
                <StaffRow
                  key={m.id}
                  member={m}
                  isMe={m.id === me?.id}
                  onRole={(role) => changeRole.mutate({ id: m.id, role })}
                  onToggle={() => toggle.mutate({ id: m.id, active: m.status !== "ACTIVE" })}
                />
              ))}
              {staff.data?.length === 0 && (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Text size="sm" c="#94A3B8" ta="center" py="lg">
                      Aucun membre.
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Paper>
      <CreateStaffModal opened={creating} onClose={() => setCreating(false)} />
    </Stack>
  );
}

function StaffRow({
  member: m,
  isMe,
  onRole,
  onToggle,
}: {
  member: StaffMember;
  isMe: boolean;
  onRole: (r: UserRole) => void;
  onToggle: () => void;
}) {
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" fw={600} c="#1E293B">
          {m.displayName}
          {isMe && (
            <Text span size="xs" c="#94A3B8">
              {" "}
              (vous)
            </Text>
          )}
        </Text>
        <Text size="xs" c="#94A3B8" ff="monospace">
          {m.login}
        </Text>
      </Table.Td>
      <Table.Td>
        <Select
          size="xs"
          w={190}
          data={ROLE_OPTIONS}
          value={m.role}
          onChange={(v) => v && v !== m.role && onRole(v as UserRole)}
          disabled={isMe}
          allowDeselect={false}
          aria-label="Profil"
        />
      </Table.Td>
      <Table.Td fz="sm">{formatPhone(m.phone)}</Table.Td>
      <Table.Td fz="sm" c="#64748B">
        {m.lastLoginAt ? formatDateTime(m.lastLoginAt) : "Jamais"}
      </Table.Td>
      <Table.Td>
        <StatusPill tone={m.status === "ACTIVE" ? "protected" : "masked"}>
          {m.status === "ACTIVE" ? "Actif" : "Désactivé"}
        </StatusPill>
      </Table.Td>
      <Table.Td ta="right">
        {!isMe && (
          <Button
            size="xs"
            variant="default"
            color={m.status === "ACTIVE" ? "red" : undefined}
            onClick={onToggle}
          >
            {m.status === "ACTIVE" ? "Désactiver" : "Réactiver"}
          </Button>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function CreateStaffModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    displayName: "",
    login: "",
    email: "",
    phone: "",
    role: "SUPPORT",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useMutation({
    mutationFn: staffApi.create,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["staff"] });
      setForm({ displayName: "", login: "", email: "", phone: "", role: "SUPPORT" });
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = staffCreateSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    create.mutate(parsed.data);
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.currentTarget.value;
    setForm((f) => ({ ...f, [key]: value }));
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <Text fw={700} size="lg" c="#1E293B">
          Nouveau membre HOMNET
        </Text>
      }
      size="lg"
      radius="lg"
      centered
    >
      <form onSubmit={submit} noValidate>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput
              label="Nom"
              required
              value={form.displayName}
              onChange={set("displayName")}
              error={errors.displayName}
            />
            <TextInput
              label="Identifiant"
              required
              value={form.login}
              onChange={set("login")}
              error={errors.login}
              autoCapitalize="none"
            />
            <TextInput
              label="E-mail"
              required
              value={form.email}
              onChange={set("email")}
              error={errors.email}
            />
            <TextInput
              label="Téléphone (OTP)"
              required
              placeholder="+237 6 …"
              value={form.phone}
              onChange={set("phone")}
              error={errors.phone}
            />
          </SimpleGrid>
          <Select
            label="Profil"
            data={ROLE_OPTIONS}
            value={form.role}
            onChange={(v) => setForm((f) => ({ ...f, role: v ?? "SUPPORT" }))}
            allowDeselect={false}
          />
          {create.error && (
            <Text size="sm" c="red.7" role="alert">
              {errorMessage(create.error)}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={create.isPending}>
              Créer et envoyer l'activation
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

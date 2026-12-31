import {
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  Select,
  Grid,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  Textarea,
  TextInput,
  Title,
} from "@mantine/core";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconAlert, IconDownload, IconShield } from "../../components/icons";
import { IconInfo } from "../../components/ui-icons";
import {
  EvidenceProtectionStatusBadge,
  ExportStatusBadge,
  exportStatusLabel,
  protectionStatusLabel,
} from "../../features/portal/components/StatusBadge";
import { SortableTh, sortRows } from "../../components/SortableTh";
import type { SortState } from "@camera-ftp/shared";
import { downloadExport } from "../../features/portal/downloads";
import {
  useCameras,
  useCreateEvidenceProtection,
  useCreateExportRequest,
  useEvidenceProtections,
  useExportRequests,
  useRenewEvidenceProtection,
} from "../../features/portal/hooks";
import {
  addDays,
  endOfDay,
  parseDateInput,
  startOfDay,
  toDateInputValue,
} from "../../features/portal/periods";
import type { EvidenceProtection, ExportRequest, PortalCamera } from "../../features/portal/types";
import { formatBytes, formatDate } from "../../lib/format";

const ARCHIVE_DAYS = 90;

interface ArchiveInput {
  cameraId: string;
  from: string;
  to: string;
  reason: string;
}

interface ArchiveRequestFormProps {
  kind: "export" | "protection";
  cameras: PortalCamera[];
  submitting: boolean;
  onSubmit: (input: ArchiveInput) => Promise<void>;
}

function ArchiveRequestForm({ kind, cameras, submitting, onSubmit }: ArchiveRequestFormProps) {
  const defaultDate = toDateInputValue(addDays(new Date(), -1));
  const archiveStart = startOfDay(addDays(new Date(), -ARCHIVE_DAYS));
  const todayEnd = endOfDay(new Date());
  const [cameraId, setCameraId] = useState(
    cameras.find((camera) => camera.hasImages)?.id ?? cameras[0]?.id ?? "",
  );
  const [from, setFrom] = useState(defaultDate);
  const [to, setTo] = useState(defaultDate);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isExport = kind === "export";
  const title = isExport ? "Nouvelle demande d'export" : "Nouvelle protection de preuves";
  const description = isExport
    ? "Récupérez une archive d'images archivées."
    : "Demandez à conserver une période au-delà de la durée prévue.";
  const info = isExport
    ? "La demande est validée par HOMNET. Vous recevrez un lien de téléchargement sécurisé."
    : "Service payant à la demande. Les images de la période protégée ne sont pas supprimées tant que la protection est active. La durée est fixée à la validation et peut être renouvelée.";
  const successMessage = isExport
    ? "Votre demande d'export a été enregistrée. HOMNET vérifie les droits et la disponibilité des images avant de préparer l'archive."
    : "Votre demande de protection a été enregistrée. La durée sera fixée lors de la validation par HOMNET.";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    const fromDate = parseDateInput(from);
    const toDate = parseDateInput(to);

    if (!cameraId) {
      setError("Sélectionnez une caméra.");
      return;
    }
    if (!cameras.find((camera) => camera.id === cameraId)?.hasImages) {
      setError("Cette caméra n'a pas encore transmis d'image.");
      return;
    }
    if (!fromDate || !toDate) {
      setError("Renseignez les dates de début et de fin.");
      return;
    }
    if (fromDate.getTime() < archiveStart.getTime()) {
      setError(`La date de début doit rester dans les ${ARCHIVE_DAYS} derniers jours.`);
      return;
    }
    if (toDate.getTime() > todayEnd.getTime()) {
      setError("La date de fin ne peut pas dépasser aujourd'hui.");
      return;
    }
    if (fromDate.getTime() > toDate.getTime()) {
      setError("La date de fin doit être postérieure à la date de début.");
      return;
    }
    if (reason.trim().length < 5) {
      setError("Précisez un motif d'au moins 5 caractères.");
      return;
    }

    try {
      await onSubmit({
        cameraId,
        from: startOfDay(fromDate).toISOString(),
        to: endOfDay(toDate).toISOString(),
        reason: reason.trim(),
      });
      setReason("");
      setSuccess(successMessage);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Impossible d'enregistrer votre demande.",
      );
    }
  }

  return (
    <Paper withBorder radius="md" p="lg">
      <form onSubmit={handleSubmit}>
        <Stack gap="md">
          <Group justify="space-between" align="flex-start" wrap="nowrap">
            <Stack gap={4}>
              <Title order={3}>{title}</Title>
              <Text size="sm" c="dimmed">
                {description}
              </Text>
            </Stack>
            {isExport ? <IconDownload size={24} /> : <IconShield size={24} />}
          </Group>

          <Alert color={isExport ? "blue" : "grape"} variant="light" icon={<IconAlert size={18} />}>
            {info}
          </Alert>

          <Select
            label="Caméra"
            placeholder="Sélectionnez une caméra"
            data={cameras.map((camera) => ({
              value: camera.id,
              label: camera.hasImages ? camera.name : `${camera.name} · aucune image`,
              disabled: !camera.hasImages,
            }))}
            value={cameraId}
            onChange={(value) => setCameraId(value ?? "")}
            disabled={cameras.length === 0}
            searchable
            required
          />

          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <TextInput
              type="date"
              label="Du"
              value={from}
              min={toDateInputValue(archiveStart)}
              max={toDateInputValue(todayEnd)}
              onChange={(event) => setFrom(event.currentTarget.value)}
              required
            />
            <TextInput
              type="date"
              label="Au"
              value={to}
              min={toDateInputValue(archiveStart)}
              max={toDateInputValue(todayEnd)}
              onChange={(event) => setTo(event.currentTarget.value)}
              required
            />
          </SimpleGrid>

          <Textarea
            label="Motif"
            description="Décrivez l'usage prévu ou l'incident concerné."
            placeholder="Ex. dossier assurance, litige livraison…"
            value={reason}
            onChange={(event) => setReason(event.currentTarget.value)}
            minRows={3}
            maxLength={500}
            required
          />

          {error ? (
            <Alert color="red" variant="light" icon={<IconAlert size={18} />}>
              {error}
            </Alert>
          ) : null}

          {success ? (
            <Alert color="green" variant="light">
              {success}
            </Alert>
          ) : null}

          <Group justify="flex-end">
            <Button
              type="submit"
              loading={submitting}
              disabled={!cameras.some((camera) => camera.hasImages)}
            >
              Envoyer la demande
            </Button>
          </Group>
        </Stack>
      </form>
    </Paper>
  );
}

type RequestItem =
  { kind: "export"; request: ExportRequest } | { kind: "protection"; request: EvidenceProtection };

/** Tri des demandes d'archives (PH-14) ; par défaut les plus récentes d'abord. */
type RequestSortField = "requestedAt" | "kind" | "camera" | "period" | "status";

function requestSortValue(item: RequestItem, field: RequestSortField): string {
  switch (field) {
    case "requestedAt":
      return item.request.requestedAt;
    case "kind":
      return item.kind === "export" ? "Export" : "Protection";
    case "camera":
      return item.request.cameraName;
    case "period":
      return item.request.from;
    case "status":
      return item.kind === "export"
        ? exportStatusLabel(item.request.status)
        : protectionStatusLabel(item.request.status);
  }
}

interface RequestRowProps {
  item: RequestItem;
  renewingId: string | null;
  downloadingId: string | null;
  onRenew: (id: string) => void;
  onDownload: (request: ExportRequest) => void;
}

function RequestRow({ item, renewingId, downloadingId, onRenew, onDownload }: RequestRowProps) {
  if (item.kind === "export") {
    const request = item.request;
    return (
      <Table.Tr>
        <Table.Td>
          <Badge color="blue" variant="light" leftSection={<IconDownload size={12} />}>
            Export
          </Badge>
        </Table.Td>
        <Table.Td>
          <Text size="sm" fw={600}>
            {request.cameraName}
          </Text>
          {request.reference ? (
            <Text size="xs" c="dimmed">
              Réf. {request.reference}
            </Text>
          ) : null}
        </Table.Td>
        <Table.Td>
          <Text size="sm">
            {formatDate(request.from)} → {formatDate(request.to)}
          </Text>
        </Table.Td>
        <Table.Td>
          <Stack gap={4}>
            <ExportStatusBadge status={request.status} />
            <Text size="xs" c="dimmed">
              {request.status === "ready" && request.archiveSizeBytes !== null
                ? `ZIP · ${formatBytes(request.archiveSizeBytes)}`
                : `Demandé le ${formatDate(request.requestedAt)}`}
            </Text>
          </Stack>
        </Table.Td>
        <Table.Td>
          {request.status === "ready" ? (
            <Button
              size="xs"
              variant="light"
              leftSection={<IconDownload size={14} />}
              loading={downloadingId === request.id}
              onClick={() => onDownload(request)}
            >
              Télécharger
            </Button>
          ) : (
            <Text size="sm" c="dimmed">
              -
            </Text>
          )}
        </Table.Td>
      </Table.Tr>
    );
  }

  const request = item.request;
  const canRenew = request.status === "active" && request.renewable && !request.renewalRequested;

  return (
    <Table.Tr>
      <Table.Td>
        <Badge color="grape" variant="light" leftSection={<IconShield size={12} />}>
          Protection
        </Badge>
      </Table.Td>
      <Table.Td>
        <Text size="sm" fw={600}>
          {request.cameraName}
        </Text>
        {request.reference ? (
          <Text size="xs" c="dimmed">
            Réf. {request.reference}
          </Text>
        ) : null}
      </Table.Td>
      <Table.Td>
        <Text size="sm">
          {formatDate(request.from)} → {formatDate(request.to)}
        </Text>
      </Table.Td>
      <Table.Td>
        <Stack gap={4}>
          <EvidenceProtectionStatusBadge status={request.status} />
          <Text size="xs" c={request.renewalRequested ? "blue" : "dimmed"}>
            {request.renewalRequested
              ? "Renouvellement demandé"
              : request.activeUntil
                ? `Active jusqu'au ${formatDate(request.activeUntil)}`
                : `Demandé le ${formatDate(request.requestedAt)}`}
          </Text>
          {request.paymentPending && (
            <Text size="xs" c="orange.8">
              Provisoire : en attente de paiement
            </Text>
          )}
        </Stack>
      </Table.Td>
      <Table.Td>
        {canRenew ? (
          <Button
            size="xs"
            variant="light"
            loading={renewingId === request.id}
            onClick={() => onRenew(request.id)}
          >
            Renouveler
          </Button>
        ) : request.renewalRequested ? (
          <Text size="xs" c="blue">
            En attente
          </Text>
        ) : (
          <Text size="sm" c="dimmed">
            -
          </Text>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

export function ExportsPage() {
  const cameras = useCameras();
  const exportRequests = useExportRequests();
  const protections = useEvidenceProtections();
  const createExport = useCreateExportRequest();
  const createProtection = useCreateEvidenceProtection();
  const renew = useRenewEvidenceProtection();
  const [renewMessage, setRenewMessage] = useState<string | null>(null);
  const [renewError, setRenewError] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [sort, setSort] = useState<SortState<RequestSortField>>({
    sort: "requestedAt",
    order: "desc",
  });

  const requests = useMemo<RequestItem[]>(() => {
    const items: RequestItem[] = [
      ...(exportRequests.data ?? []).map((request) => ({
        kind: "export" as const,
        request,
      })),
      ...(protections.data ?? []).map((request) => ({
        kind: "protection" as const,
        request,
      })),
    ];
    return sortRows(items, sort, requestSortValue);
  }, [exportRequests.data, protections.data, sort]);

  if (cameras.isPending || exportRequests.isPending || protections.isPending) {
    return <LoadingState label="Chargement de vos demandes…" />;
  }

  if (
    cameras.isError ||
    exportRequests.isError ||
    protections.isError ||
    !cameras.data ||
    !exportRequests.data ||
    !protections.data
  ) {
    return (
      <ErrorState
        message="Impossible de charger vos demandes d'export et de protection."
        onRetry={() => {
          void cameras.refetch();
          void exportRequests.refetch();
          void protections.refetch();
        }}
      />
    );
  }

  async function handleRenew(id: string) {
    setRenewMessage(null);
    setRenewError(null);
    try {
      await renew.mutateAsync(id);
      setRenewMessage("Votre demande de renouvellement a été enregistrée.");
    } catch (error) {
      setRenewError(
        error instanceof Error ? error.message : "Impossible d'enregistrer le renouvellement.",
      );
    }
  }

  async function handleDownload(request: ExportRequest) {
    setDownloadMessage(null);
    setDownloadError(null);
    setDownloadingId(request.id);
    try {
      await downloadExport(request);
      setDownloadMessage(
        `Le téléchargement de l'export${
          request.reference ? ` ${request.reference}` : ""
        } a été préparé.`,
      );
    } catch (error) {
      setDownloadError(
        error instanceof Error
          ? error.message
          : "Le téléchargement de l'export n'a pas pu être préparé.",
      );
    } finally {
      setDownloadingId(null);
    }
  }

  const renewingId = renew.isPending ? (renew.variables ?? null) : null;

  // Liste des demandes : à côté des formulaires et dans l'onglet « Mes demandes ».
  const requestsPanel = (
    <Paper withBorder radius="md" p="md">
      <Group justify="space-between" align="center" mb="sm">
        <Title order={3} fz="lg">
          Mes demandes
        </Title>
        <Badge variant="light" size="lg">
          {requests.length}
        </Badge>
      </Group>

      {renewMessage ? (
        <Alert color="green" variant="light" mb="sm">
          {renewMessage}
        </Alert>
      ) : null}

      {renewError ? (
        <Alert color="red" variant="light" icon={<IconAlert size={18} />} mb="sm">
          {renewError}
        </Alert>
      ) : null}

      {downloadMessage ? (
        <Alert color="green" variant="light" mb="sm">
          {downloadMessage}
        </Alert>
      ) : null}

      {downloadError ? (
        <Alert color="red" variant="light" icon={<IconAlert size={18} />} mb="sm">
          {downloadError}
        </Alert>
      ) : null}

      <Table.ScrollContainer minWidth={640}>
        <Table verticalSpacing="sm" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <SortableTh field="kind" sort={sort} onSort={setSort}>
                Type
              </SortableTh>
              <SortableTh field="camera" sort={sort} onSort={setSort}>
                Caméra
              </SortableTh>
              <SortableTh field="period" sort={sort} onSort={setSort} firstOrder="desc">
                Période
              </SortableTh>
              <SortableTh field="status" sort={sort} onSort={setSort}>
                État
              </SortableTh>
              <Table.Th>Action</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {requests.map((item) => (
              <RequestRow
                key={`${item.kind}-${item.request.id}`}
                item={item}
                renewingId={renewingId}
                downloadingId={downloadingId}
                onRenew={(id) => void handleRenew(id)}
                onDownload={(request) => void handleDownload(request)}
              />
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {requests.length === 0 ? (
        <Text size="sm" c="dimmed" ta="center" py="md">
          Aucune demande pour le moment.
        </Text>
      ) : null}
    </Paper>
  );

  return (
    <Stack gap="lg">
      <PageHeader
        title="Exports et protection des preuves"
        subtitle="Récupérez des archives ou demandez à conserver une période au-delà de la durée prévue."
      />

      <Tabs defaultValue="export" keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="export">Demander un export</Tabs.Tab>
          <Tabs.Tab value="protection">Protection des preuves</Tabs.Tab>
          <Tabs.Tab value="requests">Mes demandes ({requests.length})</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="export" pt="lg">
          <Grid gap="md">
            <Grid.Col span={{ base: 12, lg: 7 }}>
              <ArchiveRequestForm
                kind="export"
                cameras={cameras.data}
                submitting={createExport.isPending}
                onSubmit={async (input) => {
                  await createExport.mutateAsync(input);
                }}
              />
            </Grid.Col>
            <Grid.Col span={{ base: 12, lg: 5 }}>{requestsPanel}</Grid.Col>
          </Grid>
        </Tabs.Panel>

        <Tabs.Panel value="protection" pt="lg">
          <Grid gap="md">
            <Grid.Col span={{ base: 12, lg: 7 }}>
              <ArchiveRequestForm
                kind="protection"
                cameras={cameras.data}
                submitting={createProtection.isPending}
                onSubmit={async (input) => {
                  await createProtection.mutateAsync(input);
                }}
              />
            </Grid.Col>
            <Grid.Col span={{ base: 12, lg: 5 }}>{requestsPanel}</Grid.Col>
          </Grid>
        </Tabs.Panel>

        <Tabs.Panel value="requests" pt="lg">
          {requestsPanel}
        </Tabs.Panel>
      </Tabs>

      <Alert
        color="blue"
        variant="light"
        icon={<IconInfo size={18} />}
        title="Protection des preuves"
      >
        Service payant à la demande. Les images de la période protégée ne sont pas supprimées tant
        que la protection est active.
      </Alert>
    </Stack>
  );
}

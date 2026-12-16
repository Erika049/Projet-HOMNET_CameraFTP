import {
  Alert,
  Box,
  Button,
  Card,
  Checkbox,
  Grid,
  Group,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  ThemeIcon,
  Title,
} from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconCheck, IconVideo } from "../../components/icons";
import { ScenePlaceholder } from "../../features/portal/components/ScenePlaceholder";
import { VideoStatusBadge } from "../../features/portal/components/StatusBadge";
import {
  useCameras,
  useCreateVideoRequest,
  isOfferLoadFailure,
  retentionDaysOf,
  useOffer,
  useVideoPreview,
  useVideos,
} from "../../features/portal/hooks";
import {
  addDays,
  combineDateAndTime,
  endOfDay,
  parseDateInput,
  startOfDay,
  toDateInputValue,
  toTimeInputValue,
} from "../../features/portal/periods";
import type { VideoCadence, VideoRequest } from "../../features/portal/types";
import { formatDate, formatDuration, formatNumber, formatTime } from "../../lib/format";

const CADENCE_OPTIONS = [
  { label: "5 i/s · lent", value: "5" },
  { label: "10 i/s", value: "10" },
  { label: "15 i/s · par défaut", value: "15" },
  { label: "25 i/s · fluide", value: "25" },
];

function parseIso(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseCadence(value: string | null): VideoCadence {
  const cadence = Number(value);
  return cadence === 5 || cadence === 10 || cadence === 15 || cadence === 25 ? cadence : 15;
}

function shortCameraName(name: string): string {
  const parts = name.split("–");
  return (parts[parts.length - 1] ?? name).trim();
}

function buildVideoName(cameraName: string, date: string): string {
  const parsed = parseDateInput(date);
  if (!parsed) return "Nouveau timelapse";
  const day = new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
  })
    .format(parsed)
    .replace(".", "");
  return `${shortCameraName(cameraName)} – ${day}`;
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <Group justify="space-between" gap="sm" wrap="nowrap">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} ta="right">
        {value}
      </Text>
    </Group>
  );
}

function formatVideoPeriod(from: string, to: string): string {
  const fromDate = new Date(from);
  const toDate = new Date(to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return "-";

  if (fromDate.toDateString() === toDate.toDateString()) {
    return `${formatDate(from)} à ${formatTime(from)} → ${formatTime(to)}`;
  }
  return `${formatDate(from)} ${formatTime(from)} → ${formatDate(to)} ${formatTime(to)}`;
}

export function NewVideoPage() {
  const [searchParams] = useSearchParams();
  const initialFrom = parseIso(searchParams.get("from"));
  const initialTo = parseIso(searchParams.get("to"));
  const initialDate = initialFrom ? toDateInputValue(initialFrom) : toDateInputValue(new Date());
  const initialStart = initialFrom ? toTimeInputValue(initialFrom) : "07:00";
  const initialEnd = initialTo ? toTimeInputValue(initialTo) : "18:00";

  const [cameraId, setCameraId] = useState(searchParams.get("camera") ?? "");
  const [date, setDate] = useState(initialDate);
  const [startTime, setStartTime] = useState(initialStart);
  const [endTime, setEndTime] = useState(initialEnd);
  const [cadence, setCadence] = useState<VideoCadence>(() =>
    parseCadence(searchParams.get("cadence")),
  );
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [regenerate, setRegenerate] = useState(searchParams.get("regenerate") === "1");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [created, setCreated] = useState<VideoRequest | null>(null);

  const cameras = useCameras();
  const offer = useOffer();
  const videos = useVideos();
  const createVideo = useCreateVideoRequest();

  const selectedCamera = cameras.data?.find((camera) => camera.id === cameraId);
  const retentionDays = retentionDaysOf(offer.data);
  // Période maximale de l'offre (§9.9), plafonnée à 24 h par le formulaire (une date, deux heures).
  const maxPeriodHours = offer.data?.maxVideoPeriodHours ?? 24;
  const retentionStart = startOfDay(new Date(Date.now() - retentionDays * 86_400_000));
  const todayEnd = endOfDay(new Date());
  const fromDate = combineDateAndTime(date, startTime);
  const sameDayToDate = combineDateAndTime(date, endTime);
  const crossesMidnight = Boolean(
    fromDate && sameDayToDate && sameDayToDate.getTime() < fromDate.getTime(),
  );
  const toDate = crossesMidnight && sameDayToDate ? addDays(sameDayToDate, 1) : sameDayToDate;

  const dateError = useMemo(() => {
    const parsed = parseDateInput(date);
    if (!parsed) return "Sélectionnez une date.";
    if (parsed.getTime() < retentionStart.getTime()) {
      return `La date doit être postérieure au ${formatDate(retentionStart.toISOString())}.`;
    }
    if (parsed.getTime() > todayEnd.getTime()) {
      return "La date ne peut pas dépasser aujourd'hui.";
    }
    return null;
  }, [date, retentionStart, todayEnd]);

  const timeError = useMemo(() => {
    if (!startTime || !endTime) {
      return "Renseignez l'heure de début et l'heure de fin.";
    }
    if (!fromDate || !toDate) {
      return "Les heures saisies ne sont pas valides.";
    }
    if (toDate.getTime() <= fromDate.getTime()) {
      return "L'heure de fin doit être postérieure à l'heure de début.";
    }
    if (toDate.getTime() > todayEnd.getTime()) {
      return "La période ne peut pas se terminer dans le futur.";
    }
    if (toDate.getTime() - fromDate.getTime() > maxPeriodHours * 3_600_000) {
      return `La période ne peut pas dépasser ${maxPeriodHours} h avec votre offre.`;
    }
    return null;
  }, [startTime, endTime, fromDate, toDate, todayEnd, maxPeriodHours]);

  const nameError = name.trim() ? null : "Donnez un nom à la vidéo.";
  const cameraOptions = (cameras.data ?? []).map((camera) => ({
    value: camera.id,
    label: camera.hasImages ? camera.name : `${camera.name} · aucune image`,
    disabled: !camera.hasImages,
  }));
  const activeGenerations =
    videos.data?.filter((video) => video.status === "PENDING" || video.status === "PROCESSING")
      .length ?? 0;
  const videosTotal = videos.data?.length ?? 0;
  const maxConcurrent = offer.data?.concurrentGenerations ?? null;
  const maxVideos = offer.data?.maxVideos ?? null;
  const concurrentLimitReached = maxConcurrent !== null && activeGenerations >= maxConcurrent;
  const videosLimitReached = maxVideos !== null && videosTotal >= maxVideos;

  const previewEnabled = Boolean(selectedCamera && fromDate && toDate && !dateError && !timeError);
  const preview = useVideoPreview(
    {
      cameraId: selectedCamera?.id ?? "",
      from: fromDate?.toISOString() ?? "",
      to: toDate?.toISOString() ?? "",
      cadence,
    },
    previewEnabled,
  );

  useEffect(() => {
    if (!cameras.data) return;
    const current = cameras.data.find((camera) => camera.id === cameraId);
    if (current?.hasImages) return;
    const preferred =
      cameras.data.find((camera) => camera.status === "active" && camera.hasImages) ??
      cameras.data.find((camera) => camera.hasImages) ??
      cameras.data[0];
    if (preferred && preferred.id !== cameraId) setCameraId(preferred.id);
  }, [cameraId, cameras.data]);

  useEffect(() => {
    if (!nameTouched && selectedCamera) {
      setName(buildVideoName(selectedCamera.name, date));
    }
  }, [nameTouched, selectedCamera, date]);

  if (created) {
    return (
      <Stack gap="lg">
        <PageHeader
          title="Demande enregistrée"
          subtitle="Votre vidéo timelapse est en attente de génération."
        />

        <Card withBorder radius="md" p="xl" maw={760}>
          <Stack align="center" gap="md">
            <ThemeIcon size={56} radius="xl" variant="light" color="green">
              <IconCheck size={28} />
            </ThemeIcon>
            <Title order={3} ta="center">
              Votre demande est en attente
            </Title>
            <Text c="dimmed" ta="center">
              La vidéo sera générée en arrière-plan à partir des images disponibles. Vous serez
              prévenu dès qu'elle sera prête.
            </Text>
            <VideoStatusBadge status={created.status} />
          </Stack>

          <Stack gap="xs" mt="lg">
            <InfoRow label="Nom" value={created.name} />
            <InfoRow label="Caméra" value={created.cameraName} />
            <InfoRow label="Période" value={formatVideoPeriod(created.from, created.to)} />
            <InfoRow label="Cadence" value={`${created.cadence} images/s`} />
            <InfoRow label="Images disponibles" value={formatNumber(created.imageCount)} />
            <InfoRow label="Durée estimée" value={formatDuration(created.durationSeconds)} />
          </Stack>

          <Group justify="center" mt="lg" gap="sm">
            <Button component={Link} to="/videos">
              Voir mes vidéos
            </Button>
            <Button
              variant="light"
              onClick={() => {
                setCreated(null);
                setSubmitError(null);
                setRegenerate(false);
                setNameTouched(false);
                setName("");
              }}
            >
              Créer une autre vidéo
            </Button>
            <Button variant="subtle" component={Link} to="/galerie">
              Retour à la galerie
            </Button>
          </Group>
        </Card>
      </Stack>
    );
  }

  if (cameras.isPending || offer.isPending || videos.isPending) {
    return <LoadingState label="Chargement du formulaire…" />;
  }

  if (cameras.isError || isOfferLoadFailure(offer) || videos.isError) {
    return (
      <ErrorState
        message="Impossible de préparer le formulaire de génération."
        onRetry={() => {
          void cameras.refetch();
          void offer.refetch();
          void videos.refetch();
        }}
      />
    );
  }

  const existingVideo = preview.data?.existingVideo ?? null;
  const duplicateBlocked = Boolean(existingVideo) && !regenerate;
  const noImages = preview.data?.imageCount === 0;
  const previewReady = preview.data !== undefined && !preview.isPending && !preview.isError;
  const canSubmit = Boolean(
    selectedCamera &&
    !dateError &&
    !timeError &&
    !nameError &&
    !duplicateBlocked &&
    !concurrentLimitReached &&
    !videosLimitReached &&
    !noImages &&
    previewReady &&
    !createVideo.isPending,
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    if (!selectedCamera) {
      setSubmitError("Sélectionnez une caméra autorisée.");
      return;
    }
    if (dateError || timeError) {
      setSubmitError(dateError ?? timeError);
      return;
    }
    if (!fromDate || !toDate) {
      setSubmitError("Vérifiez la date et les heures de la vidéo.");
      return;
    }
    if (nameError) {
      setSubmitError(nameError);
      return;
    }
    if (duplicateBlocked) {
      setSubmitError(
        "Une vidéo existe déjà pour cette période. Cochez « Générer une nouvelle version » pour continuer.",
      );
      return;
    }
    if (noImages) {
      setSubmitError("Aucune image n'est disponible sur cette période.");
      return;
    }
    if (concurrentLimitReached) {
      setSubmitError(
        "Le nombre maximum de générations simultanées est atteint. Réessayez plus tard.",
      );
      return;
    }
    if (videosLimitReached) {
      setSubmitError("Vous avez atteint le nombre maximal de vidéos autorisées par votre offre.");
      return;
    }

    try {
      const request = await createVideo.mutateAsync({
        cameraId: selectedCamera.id,
        name: name.trim(),
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        cadence,
        regenerate,
      });
      setCreated(request);
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : "La demande n'a pas pu être enregistrée. Réessayez dans un instant.",
      );
    }
  };

  return (
    <Stack gap="lg">
      <PageHeader
        title="Nouvelle vidéo timelapse"
        subtitle="La vidéo est générée en arrière-plan : vous serez prévenu dès qu'elle sera prête."
      />

      <Grid gap="md">
        <Grid.Col span={{ base: 12, lg: 8 }}>
          <Card withBorder radius="md" p="lg">
            <Title order={3} mb="md">
              Paramètres de la vidéo
            </Title>

            <form onSubmit={handleSubmit}>
              <Stack gap="md">
                <Select
                  label="Caméra"
                  placeholder="Choisir une caméra"
                  data={cameraOptions}
                  value={cameraId || null}
                  onChange={(value) => {
                    setCameraId(value ?? "");
                    setRegenerate(false);
                    setSubmitError(null);
                  }}
                  searchable
                  allowDeselect={false}
                  required
                  disabled={cameras.isPending}
                />

                <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                  <TextInput
                    type="date"
                    label="Date"
                    value={date}
                    min={toDateInputValue(retentionStart)}
                    max={toDateInputValue(todayEnd)}
                    onChange={(event) => {
                      setDate(event.currentTarget.value);
                      setRegenerate(false);
                      setSubmitError(null);
                    }}
                    required
                    error={dateError}
                  />
                  <TextInput
                    type="time"
                    label="Heure de début"
                    value={startTime}
                    onChange={(event) => {
                      setStartTime(event.currentTarget.value);
                      setRegenerate(false);
                      setSubmitError(null);
                    }}
                    required
                  />
                  <TextInput
                    type="time"
                    label="Heure de fin"
                    value={endTime}
                    onChange={(event) => {
                      setEndTime(event.currentTarget.value);
                      setRegenerate(false);
                      setSubmitError(null);
                    }}
                    required
                    error={timeError}
                  />
                </SimpleGrid>

                <Box>
                  <Text size="sm" fw={500} mb={4}>
                    Cadence de lecture
                  </Text>
                  <Box style={{ overflowX: "auto" }}>
                    <SegmentedControl
                      fullWidth
                      value={`${cadence}`}
                      onChange={(value) => setCadence(Number(value) as VideoCadence)}
                      data={CADENCE_OPTIONS}
                    />
                  </Box>
                  <Text size="xs" c="dimmed" mt={4}>
                    Indépendante de la fréquence de capture de la caméra. À 15 i/s, 11 h de chantier
                    donnent environ 15 minutes de vidéo.
                  </Text>
                </Box>

                <TextInput
                  label="Nom de la vidéo"
                  value={name}
                  onChange={(event) => {
                    setName(event.currentTarget.value);
                    setNameTouched(true);
                    setSubmitError(null);
                  }}
                  description="Généré automatiquement, personnalisable."
                  maxLength={80}
                  required
                  error={nameError}
                />

                <Text size="xs" c="dimmed">
                  Format de sortie : MP4 (H.264). La vidéo utilise uniquement les images réellement
                  disponibles sur la période.
                </Text>

                {existingVideo ? (
                  <Alert
                    color="orange"
                    variant="light"
                    title="Une vidéo existe déjà pour cette période"
                  >
                    « {existingVideo.name} » ({existingVideo.cadence} images/s). Vous pouvez la
                    retrouver dans Mes vidéos ou générer une nouvelle version.
                    <Checkbox
                      mt="sm"
                      label="Générer une nouvelle version"
                      checked={regenerate}
                      onChange={(event) => setRegenerate(event.currentTarget.checked)}
                    />
                  </Alert>
                ) : null}

                {preview.isError ? (
                  <Alert color="red" variant="light">
                    Impossible de calculer l'aperçu de cette période.
                  </Alert>
                ) : null}

                {noImages ? (
                  <Alert color="red" variant="light" title="Aucune image disponible">
                    Cette caméra n'a pas transmis d'image sur la période sélectionnée. Choisissez
                    une autre date ou une autre plage horaire.
                  </Alert>
                ) : null}

                {preview.data && preview.data.missingRanges.length > 0 && !noImages ? (
                  <Alert
                    color="orange"
                    variant="light"
                    title="Des images manquantes sur cette période"
                  >
                    La vidéo sera partielle :{" "}
                    {preview.data.missingRanges.length === 1
                      ? "une plage sans image a été détectée"
                      : `${preview.data.missingRanges.length} plages sans image ont été détectées`}
                    . Vous pouvez continuer ou ajuster la période.
                  </Alert>
                ) : null}

                {concurrentLimitReached ? (
                  <Alert color="orange" variant="light">
                    Le nombre maximum de générations simultanées de votre offre est atteint (
                    {activeGenerations} sur {maxConcurrent}). Réessayez lorsqu'une génération sera
                    terminée.
                  </Alert>
                ) : null}

                {videosLimitReached ? (
                  <Alert color="orange" variant="light">
                    Vous avez atteint le nombre maximal de vidéos autorisées par votre offre (
                    {videosTotal} sur {maxVideos}).
                  </Alert>
                ) : null}

                {submitError ? (
                  <Alert color="red" variant="light">
                    {submitError}
                  </Alert>
                ) : null}

                <Group justify="flex-end" gap="sm">
                  <Button variant="default" component={Link} to="/videos">
                    Annuler
                  </Button>
                  <Button
                    type="submit"
                    leftSection={<IconVideo size={16} />}
                    loading={createVideo.isPending}
                    disabled={!canSubmit}
                  >
                    Lancer la génération
                  </Button>
                </Group>
              </Stack>
            </form>
          </Card>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 4 }}>
          <Stack gap="md">
            <Paper withBorder radius="md" p="lg">
              <Text fw={700} mb="sm">
                Résumé
              </Text>
              {selectedCamera ? (
                <Box
                  style={{
                    aspectRatio: "16 / 9",
                    overflow: "hidden",
                    borderRadius: 8,
                    background: "#0b1220",
                    marginBottom: 12,
                  }}
                >
                  <ScenePlaceholder
                    cameraId={selectedCamera.id}
                    seed={`${date}:${startTime}:${endTime}`}
                  />
                </Box>
              ) : null}
              <Stack gap="xs">
                <InfoRow label="Caméra" value={selectedCamera?.name ?? "-"} />
                <InfoRow
                  label="Période"
                  value={
                    fromDate && toDate
                      ? formatVideoPeriod(fromDate.toISOString(), toDate.toISOString())
                      : "-"
                  }
                />
                <InfoRow
                  label="Images disponibles"
                  value={
                    preview.isPending
                      ? "Calcul…"
                      : preview.data
                        ? formatNumber(preview.data.imageCount)
                        : "-"
                  }
                />
                <InfoRow
                  label="Durée estimée"
                  value={preview.data ? formatDuration(preview.data.estimatedDurationSeconds) : "-"}
                />
                <InfoRow
                  label="Images manquantes"
                  value={
                    preview.data
                      ? preview.data.missingRanges.length > 0
                        ? `${preview.data.missingRanges.length} plage${
                            preview.data.missingRanges.length > 1 ? "s" : ""
                          }`
                        : "Aucune"
                      : "-"
                  }
                />
              </Stack>
              {preview.data && preview.data.missingRanges.length > 0 ? (
                <Stack gap={2} mt="xs">
                  {preview.data.missingRanges.slice(0, 3).map((range) => (
                    <Text key={`${range.from}-${range.to}`} size="xs" c="dimmed">
                      {formatTime(range.from)} → {formatTime(range.to)}
                    </Text>
                  ))}
                </Stack>
              ) : null}
            </Paper>

            <Paper withBorder radius="md" p="lg">
              <Text fw={700} mb="sm">
                Limites de votre offre
              </Text>
              <Stack gap="xs">
                <InfoRow
                  label="Générations simultanées"
                  value={`${activeGenerations} sur ${maxConcurrent ?? "illimité"}`}
                />
                <InfoRow label="Période maximale" value={`${maxPeriodHours} h`} />
                <InfoRow
                  label="Vidéos conservées"
                  value={`${videosTotal} sur ${maxVideos ?? "illimité"}`}
                />
              </Stack>
            </Paper>
          </Stack>
        </Grid.Col>
      </Grid>
    </Stack>
  );
}

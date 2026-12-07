import {
  Alert,
  Box,
  Button,
  Center,
  Group,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ErrorState } from "../../components/feedback/ErrorState";
import { LoadingState } from "../../components/feedback/LoadingState";
import { PageHeader } from "../../components/layout/PageHeader";
import { IconAlert, IconVideo } from "../../components/icons";
import { GalleryImageCard } from "../../features/portal/components/GalleryImageCard";
import { ImageViewer } from "../../features/portal/components/ImageViewer";
import { useCameras, useImages, useOffer } from "../../features/portal/hooks";
import {
  endOfDay,
  parseDateInput,
  resolvePeriodRange,
  startOfDay,
  toDateInputValue,
} from "../../features/portal/periods";
import type { PeriodPreset } from "../../features/portal/periods";
import type { PortalImage } from "../../features/portal/types";
import { formatDate, formatLongDate, formatTime } from "../../lib/format";

const PAGE_SIZE = 24;

const PERIOD_OPTIONS: Array<{ label: string; value: PeriodPreset }> = [
  { label: "Aujourd'hui", value: "today" },
  { label: "Hier", value: "yesterday" },
  { label: "7 jours", value: "week" },
  { label: "30 jours", value: "month" },
  { label: "Personnalisée", value: "custom" },
];

export function GalleryPage() {
  const [searchParams] = useSearchParams();
  const [cameraId, setCameraId] = useState(searchParams.get("camera") ?? "");
  const [period, setPeriod] = useState<PeriodPreset>("today");
  const [customFrom, setCustomFrom] = useState(() => toDateInputValue(new Date()));
  const [customTo, setCustomTo] = useState(() => toDateInputValue(new Date()));
  const [page, setPage] = useState(1);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const cameras = useCameras();
  const offer = useOffer();

  useEffect(() => {
    if (!cameras.data) return;
    if (cameraId && cameras.data.some((camera) => camera.id === cameraId)) return;
    const preferred =
      cameras.data.find((camera) => camera.status === "active") ?? cameras.data[0];
    if (preferred && preferred.id !== cameraId) setCameraId(preferred.id);
  }, [cameraId, cameras.data]);

  const customError = useMemo(() => {
    if (period !== "custom") return null;
    const from = parseDateInput(customFrom);
    const to = parseDateInput(customTo);
    if (!from || !to) {
      return "Sélectionnez une date de début et une date de fin.";
    }
    if (from.getTime() > to.getTime()) {
      return "La date de début doit précéder la date de fin.";
    }
    return null;
  }, [period, customFrom, customTo]);

  const range = useMemo(
    () =>
      resolvePeriodRange(period, customFrom, customTo) ?? {
        from: startOfDay(new Date()),
        to: endOfDay(new Date()),
      },
    [period, customFrom, customTo],
  );

  const images = useImages(
    {
      cameraId: cameraId || undefined,
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      page,
      pageSize: PAGE_SIZE,
      order: "asc",
    },
    Boolean(cameraId),
  );

  if (cameras.isError) {
    return (
      <ErrorState
        message="Impossible de charger vos caméras."
        onRetry={() => cameras.refetch()}
      />
    );
  }

  const selectedCamera = cameras.data?.find((camera) => camera.id === cameraId);
  const cameraOptions = (cameras.data ?? []).map((camera) => ({
    value: camera.id,
    label: camera.hasImages ? camera.name : `${camera.name} · aucune image`,
  }));

  const retentionDays = offer.data
    ? offer.data.retentionStandardDays + offer.data.retentionExtraDays
    : 37;
  const unavailableBefore = new Date(Date.now() - retentionDays * 86_400_000);
  const pageImages = images.data?.items ?? [];
  const pageCount = Math.max(
    1,
    Math.ceil((images.data?.total ?? 0) / (images.data?.pageSize ?? PAGE_SIZE)),
  );
  const latest = images.data?.latestCapturedAt ?? null;
  const earliest = images.data?.earliestCapturedAt ?? null;
  const timeRange =
    latest && earliest ? `${formatTime(earliest)} – ${formatTime(latest)}` : null;
  const sameDay = range.from.toDateString() === range.to.toDateString();
  const longDate = formatLongDate(range.from.toISOString());
  const summaryTitle = sameDay
    ? `${longDate.charAt(0).toUpperCase()}${longDate.slice(1)}`
    : `${formatDate(range.from.toISOString())} → ${formatDate(range.to.toISOString())}`;
  const viewerImage = viewerIndex !== null ? pageImages[viewerIndex] : undefined;
  const timelapseHref = selectedCamera
    ? `/videos/nouvelle?camera=${selectedCamera.id}&from=${encodeURIComponent(
        range.from.toISOString(),
      )}&to=${encodeURIComponent(range.to.toISOString())}`
    : null;
  const frequencyLabel = selectedCamera
    ? selectedCamera.frequencySeconds === 1
      ? "1 image par seconde"
      : `1 image toutes les ${selectedCamera.frequencySeconds} secondes`
    : null;

  const resetView = () => {
    setPage(1);
    setViewerIndex(null);
  };

  const handleCameraChange = (value: string | null) => {
    setCameraId(value ?? "");
    resetView();
  };

  const handlePeriodChange = (value: string) => {
    setPeriod(value as PeriodPreset);
    resetView();
  };

  const handleOpenImage = (image: PortalImage) => {
    const index = pageImages.findIndex((item) => item.id === image.id);
    if (index >= 0) setViewerIndex(index);
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    setViewerIndex(null);
  };

  return (
    <Stack gap="lg">
      <PageHeader
        title="Galerie"
        subtitle={
          selectedCamera && frequencyLabel
            ? `${selectedCamera.name} · ${frequencyLabel}`
            : "Sélectionnez une caméra pour consulter ses images."
        }
        action={
          selectedCamera && timelapseHref ? (
            <Button
              component={Link}
              to={timelapseHref}
              leftSection={<IconVideo size={16} />}
            >
              Timelapse de cette période
            </Button>
          ) : undefined
        }
      />

      <Paper withBorder radius="md" p="md">
        <Stack gap="md">
          <Group justify="space-between" align="flex-end" gap="md" wrap="wrap">
            <Select
              label="Caméra"
              placeholder="Choisir une caméra"
              data={cameraOptions}
              value={cameraId || null}
              onChange={handleCameraChange}
              searchable
              allowDeselect={false}
              disabled={cameras.isPending}
              w={{ base: "100%", sm: 360 }}
            />
            <Box style={{ overflowX: "auto", maxWidth: "100%" }}>
              <SegmentedControl
                value={period}
                onChange={handlePeriodChange}
                data={PERIOD_OPTIONS}
                size="sm"
              />
            </Box>
          </Group>

          {period === "custom" ? (
            <Group gap="sm" align="flex-end" wrap="wrap">
              <TextInput
                type="date"
                label="Du"
                value={customFrom}
                max={toDateInputValue(new Date())}
                onChange={(event) => {
                  setCustomFrom(event.currentTarget.value);
                  resetView();
                }}
              />
              <TextInput
                type="date"
                label="Au"
                value={customTo}
                max={toDateInputValue(new Date())}
                onChange={(event) => {
                  setCustomTo(event.currentTarget.value);
                  resetView();
                }}
              />
            </Group>
          ) : null}
        </Stack>
      </Paper>

      <Alert
        color="blue"
        variant="light"
        icon={<IconAlert size={18} />}
        title="Certaines périodes sont indisponibles"
      >
        Les images antérieures au {formatDate(unavailableBefore.toISOString())} ne sont
        plus conservées. Les périodes archivées par HOMNET apparaissent hors de votre
        espace courant.
      </Alert>

      {customError ? (
        <Alert color="red" variant="light">
          {customError}
        </Alert>
      ) : null}

      {!customError ? (
        <>
          {images.isPending ? (
            <LoadingState label="Chargement des images…" />
          ) : null}

          {images.isError ? (
            <ErrorState
              message="Impossible de charger les images de cette période."
              onRetry={() => images.refetch()}
            />
          ) : null}

          {images.data ? (
            <Paper withBorder radius="md" p="md">
              <Group justify="space-between" gap="sm" wrap="wrap">
                <div>
                  <Text fw={700}>{summaryTitle}</Text>
                  <Text size="sm" c="dimmed">
                    Page {images.data.page} sur {pageCount}
                    {timeRange ? ` · ${timeRange}` : ""}
                  </Text>
                </div>
                <Text size="sm" fw={600}>
                  {images.data.total} image{images.data.total > 1 ? "s" : ""}
                </Text>
              </Group>
            </Paper>
          ) : null}

          {images.data && pageImages.length === 0 ? (
            <Paper withBorder radius="md" p="xl">
              <Center>
                <Stack gap="xs" align="center">
                  <Text fw={700}>Aucune image pour cette période</Text>
                  <Text size="sm" c="dimmed" ta="center">
                    Cette caméra n'a pas transmis d'image sur la période sélectionnée,
                    ou les images ne sont plus conservées.
                  </Text>
                </Stack>
              </Center>
            </Paper>
          ) : null}

          {pageImages.length > 0 ? (
            <SimpleGrid cols={{ base: 2, sm: 3, md: 4, lg: 6 }} spacing="sm">
              {pageImages.map((image) => (
                <GalleryImageCard
                  key={image.id}
                  image={image}
                  onOpen={handleOpenImage}
                />
              ))}
            </SimpleGrid>
          ) : null}

          {images.data && images.data.total > PAGE_SIZE ? (
            <Group justify="center" gap="md">
              <Button
                variant="default"
                onClick={() => handlePageChange(page - 1)}
                disabled={page <= 1}
              >
                Précédente
              </Button>
              <Text size="sm" c="dimmed">
                Page {page} sur {pageCount}
              </Text>
              <Button
                variant="default"
                onClick={() => handlePageChange(page + 1)}
                disabled={page >= pageCount}
              >
                Suivante
              </Button>
            </Group>
          ) : null}
        </>
      ) : null}

      {viewerImage && viewerIndex !== null ? (
        <ImageViewer
          image={viewerImage}
          index={viewerIndex}
          total={pageImages.length}
          globalIndex={(page - 1) * PAGE_SIZE + viewerIndex + 1}
          globalTotal={images.data?.total ?? pageImages.length}
          onClose={() => setViewerIndex(null)}
          onPrevious={() =>
            setViewerIndex((current) =>
              current === null ? null : Math.max(0, current - 1),
            )
          }
          onNext={() =>
            setViewerIndex((current) =>
              current === null ? null : Math.min(pageImages.length - 1, current + 1),
            )
          }
        />
      ) : null}
    </Stack>
  );
}

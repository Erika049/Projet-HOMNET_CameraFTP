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
import { IconAlert, IconDownload, IconVideo } from "../../components/icons";
import { GalleryImageCard } from "../../features/portal/components/GalleryImageCard";
import { ImageViewer } from "../../features/portal/components/ImageViewer";
import {
  downloadImage,
  downloadImages,
  MAX_DOWNLOAD_SELECTION,
} from "../../features/portal/downloads";
import {
  retentionDaysOf,
  useCameras,
  useFormerCameras,
  useImages,
  useOffer,
} from "../../features/portal/hooks";
import {
  endOfDay,
  getDisplayTimeZone,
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

const MAX_LISTED_DAYS = 10;

/** « 16/12/2026, 17/12/2026 et 3 autres jours » : jours masqués ou archivés (CON-02). */
export function unavailableDaysLabel(days: string[]): string {
  const listed = days.slice(0, MAX_LISTED_DAYS).map((day) => formatDate(`${day}T12:00:00.000Z`));
  const rest = days.length - listed.length;
  return rest > 0
    ? `${listed.join(", ")} et ${rest} autre${rest > 1 ? "s" : ""} jour${rest > 1 ? "s" : ""}`
    : listed.join(", ");
}

const ORDER_OPTIONS = [
  { value: "asc", label: "Plus anciennes d'abord" },
  { value: "desc", label: "Plus récentes d'abord" },
];

export function GalleryPage() {
  const [searchParams] = useSearchParams();
  const [cameraId, setCameraId] = useState(searchParams.get("camera") ?? "");
  const [period, setPeriod] = useState<PeriodPreset>("today");
  const [customFrom, setCustomFrom] = useState(() => toDateInputValue(new Date()));
  const [customTo, setCustomTo] = useState(() => toDateInputValue(new Date()));
  const [page, setPage] = useState(1);
  // Tri chronologique de la galerie (PH-14) ; « plus anciennes d'abord » suit le déroulé de la journée.
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [selectedImages, setSelectedImages] = useState<Map<string, PortalImage>>(new Map());
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const cameras = useCameras();
  // Caméras cédées à un autre client : leurs anciennes images restent consultables (PC-9).
  const formerCameras = useFormerCameras();
  const offer = useOffer();
  const retentionDays = retentionDaysOf(offer.data);
  const retentionStart = startOfDay(new Date(Date.now() - retentionDays * 86_400_000));
  const todayEnd = endOfDay(new Date());

  useEffect(() => {
    if (!cameras.data) return;
    if (cameraId && cameras.data.some((camera) => camera.id === cameraId)) return;
    if (cameraId && formerCameras.data?.some((camera) => camera.id === cameraId)) return;
    if (cameraId && formerCameras.isPending) return;
    const preferred = cameras.data.find((camera) => camera.status === "active") ?? cameras.data[0];
    if (preferred && preferred.id !== cameraId) setCameraId(preferred.id);
  }, [cameraId, cameras.data, formerCameras.data, formerCameras.isPending]);

  const customError = useMemo(() => {
    if (period !== "custom") return null;
    const from = parseDateInput(customFrom);
    const to = parseDateInput(customTo);
    if (!from || !to) {
      return "Sélectionnez une date de début et une date de fin.";
    }
    if (from.getTime() < retentionStart.getTime()) {
      return `Les dates antérieures au ${formatDate(
        retentionStart.toISOString(),
      )} ne sont plus conservées.`;
    }
    if (to.getTime() > todayEnd.getTime()) {
      return "La date de fin ne peut pas dépasser aujourd'hui.";
    }
    if (from.getTime() > to.getTime()) {
      return "La date de début doit précéder la date de fin.";
    }
    return null;
  }, [period, customFrom, customTo, retentionStart, todayEnd]);

  const requestedRange = resolvePeriodRange(period, customFrom, customTo) ?? {
    from: startOfDay(new Date()),
    to: todayEnd,
  };
  const range = {
    from:
      requestedRange.from.getTime() < retentionStart.getTime()
        ? retentionStart
        : requestedRange.from,
    to: requestedRange.to.getTime() > todayEnd.getTime() ? todayEnd : requestedRange.to,
  };
  const rangeClamped =
    range.from.getTime() !== requestedRange.from.getTime() ||
    range.to.getTime() !== requestedRange.to.getTime();

  const images = useImages(
    {
      cameraId: cameraId || undefined,
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      page,
      pageSize: PAGE_SIZE,
      order,
    },
    Boolean(cameraId),
  );

  if (cameras.isError) {
    return (
      <ErrorState message="Impossible de charger vos caméras." onRetry={() => cameras.refetch()} />
    );
  }

  const selectedCamera = cameras.data?.find((camera) => camera.id === cameraId);
  const selectedFormer = formerCameras.data?.find((camera) => camera.id === cameraId);
  const ownOptions = (cameras.data ?? []).map((camera) => ({
    value: camera.id,
    label: camera.hasImages ? camera.name : `${camera.name} · aucune image`,
  }));
  const formerOptions = (formerCameras.data ?? []).map((camera) => ({
    value: camera.id,
    label: `${camera.name} · transférée, images jusqu'au ${formatDate(camera.imagesAvailableUntil)}`,
  }));
  const cameraOptions =
    formerOptions.length > 0
      ? [
          { group: "Mes caméras", items: ownOptions },
          { group: "Caméras transférées", items: formerOptions },
        ]
      : ownOptions;

  const retentionDaysLabel = `${retentionDays} jour${retentionDays > 1 ? "s" : ""}`;
  const pageImages = images.data?.items ?? [];
  const unavailable = images.data?.unavailableDays ?? [];
  const pageCount = Math.max(
    1,
    Math.ceil((images.data?.total ?? 0) / (images.data?.pageSize ?? PAGE_SIZE)),
  );
  const latest = images.data?.latestCapturedAt ?? null;
  const earliest = images.data?.earliestCapturedAt ?? null;
  const timeRange = latest && earliest ? `${formatTime(earliest)} – ${formatTime(latest)}` : null;
  const sameDay = range.from.toDateString() === range.to.toDateString();
  const longDate = formatLongDate(range.from.toISOString());
  const summaryTitle = sameDay
    ? `${longDate.charAt(0).toUpperCase()}${longDate.slice(1)}`
    : `${formatDate(range.from.toISOString())} → ${formatDate(range.to.toISOString())}`;
  const viewerImage = viewerIndex !== null ? pageImages[viewerIndex] : undefined;
  const selectedCount = selectedImages.size;
  const selectionLimitReached = selectedCount >= MAX_DOWNLOAD_SELECTION;
  const pageAllSelected =
    pageImages.length > 0 && pageImages.every((image) => selectedImages.has(image.id));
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

  const resetSelection = () => {
    setSelectedImages(new Map());
    setSelectionError(null);
    setDownloadMessage(null);
    setDownloadError(null);
  };

  const handleCameraChange = (value: string | null) => {
    setCameraId(value ?? "");
    resetView();
    resetSelection();
  };

  const handlePeriodChange = (value: string) => {
    setPeriod(value as PeriodPreset);
    resetView();
    resetSelection();
  };

  const handleSelectImage = (image: PortalImage, selected: boolean) => {
    setSelectionError(null);
    setDownloadMessage(null);
    setDownloadError(null);
    if (selected && selectedImages.size >= MAX_DOWNLOAD_SELECTION) {
      setSelectionError(
        `Vous pouvez sélectionner au maximum ${MAX_DOWNLOAD_SELECTION} images par téléchargement.`,
      );
      return;
    }
    setSelectedImages((current) => {
      const next = new Map(current);
      if (selected) {
        next.set(image.id, image);
      } else {
        next.delete(image.id);
      }
      return next;
    });
  };

  const handleSelectPage = () => {
    setSelectionError(null);
    setDownloadMessage(null);
    const next = new Map(selectedImages);
    for (const image of pageImages) {
      if (next.size >= MAX_DOWNLOAD_SELECTION) {
        setSelectionError(
          `Vous pouvez sélectionner au maximum ${MAX_DOWNLOAD_SELECTION} images par téléchargement.`,
        );
        break;
      }
      next.set(image.id, image);
    }
    setSelectedImages(next);
  };

  const handleClearSelection = () => {
    setSelectedImages(new Map());
    setSelectionError(null);
    setDownloadMessage(null);
    setDownloadError(null);
  };

  const handleDownloadSelected = async () => {
    if (selectedImages.size === 0) return;
    setDownloading(true);
    setDownloadError(null);
    setDownloadMessage(null);
    try {
      await downloadImages(Array.from(selectedImages.values()));
      setDownloadMessage(
        `Le téléchargement de ${selectedImages.size} image${
          selectedImages.size > 1 ? "s" : ""
        } a été préparé.`,
      );
    } catch (error) {
      setDownloadError(
        error instanceof Error
          ? error.message
          : "Le téléchargement a échoué. Réessayez dans un instant.",
      );
    } finally {
      setDownloading(false);
    }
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
            : selectedFormer
              ? `${selectedFormer.name} · transférée le ${formatDate(selectedFormer.transferredAt)} à un autre client ; vos images restent consultables jusqu'au ${formatDate(selectedFormer.imagesAvailableUntil)}.`
              : "Sélectionnez une caméra pour consulter ses images."
        }
        action={
          selectedCamera && timelapseHref && sameDay ? (
            <Button component={Link} to={timelapseHref} leftSection={<IconVideo size={16} />}>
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
            <Select
              label="Ordre"
              data={ORDER_OPTIONS}
              value={order}
              onChange={(value) => {
                if (value !== "asc" && value !== "desc") return;
                setOrder(value);
                handlePageChange(1);
              }}
              allowDeselect={false}
              w={{ base: "100%", sm: 220 }}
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
                min={toDateInputValue(retentionStart)}
                max={toDateInputValue(todayEnd)}
                onChange={(event) => {
                  setCustomFrom(event.currentTarget.value);
                  resetView();
                }}
              />
              <TextInput
                type="date"
                label="Au"
                value={customTo}
                min={toDateInputValue(retentionStart)}
                max={toDateInputValue(todayEnd)}
                onChange={(event) => {
                  setCustomTo(event.currentTarget.value);
                  resetView();
                }}
              />
            </Group>
          ) : null}

          <Text size="xs" c="dimmed">
            Fuseau horaire : {getDisplayTimeZone()} · périodes incluses de 00:00 à 23:59 ·
            conservation de {retentionDaysLabel}.
          </Text>
        </Stack>
      </Paper>

      <Alert
        color="blue"
        variant="light"
        icon={<IconAlert size={18} />}
        title="Certaines périodes sont indisponibles"
      >
        Les images antérieures au {formatDate(retentionStart.toISOString())} ne sont plus
        conservées.
        {unavailable.length > 0
          ? ` Jours rendus indisponibles par HOMNET sur cette période : ${unavailableDaysLabel(unavailable)}.`
          : null}
      </Alert>

      {customError ? (
        <Alert color="red" variant="light">
          {customError}
        </Alert>
      ) : null}

      {rangeClamped && !customError ? (
        <Alert color="yellow" variant="light">
          La période affichée a été limitée à l'historique encore disponible pour votre offre.
        </Alert>
      ) : null}

      {cameras.data && cameras.data.length === 0 ? (
        <Paper withBorder radius="md" p="xl">
          <Text c="dimmed" ta="center">
            Aucune caméra n'est encore rattachée à votre espace : la galerie s'affichera dès la
            réception des premières images.
          </Text>
        </Paper>
      ) : null}

      {!customError && cameraId ? (
        <>
          {/* isLoading (et non isPending) : une requête désactivée reste « pending » sans charger. */}
          {images.isLoading ? <LoadingState label="Chargement des images…" /> : null}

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

          {pageImages.length > 0 ? (
            <Paper withBorder radius="md" p="sm">
              <Stack gap="xs">
                <Group justify="space-between" gap="sm" wrap="wrap">
                  <Group gap="sm" wrap="wrap">
                    <Button
                      variant="default"
                      size="xs"
                      onClick={handleSelectPage}
                      disabled={pageAllSelected || selectionLimitReached}
                    >
                      Sélectionner cette page
                    </Button>
                    <Button
                      variant="subtle"
                      size="xs"
                      onClick={handleClearSelection}
                      disabled={selectedCount === 0}
                    >
                      Tout désélectionner
                    </Button>
                    <Text size="sm" c="dimmed">
                      {selectedCount} / {MAX_DOWNLOAD_SELECTION} sélectionnée
                      {selectedCount > 1 ? "s" : ""}
                    </Text>
                  </Group>
                  <Button
                    leftSection={<IconDownload size={16} />}
                    onClick={handleDownloadSelected}
                    loading={downloading}
                    disabled={selectedCount === 0}
                  >
                    Télécharger ({selectedCount})
                  </Button>
                </Group>

                {selectionError ? (
                  <Alert color="orange" variant="light" p="xs">
                    {selectionError}
                  </Alert>
                ) : null}
                {downloadError ? (
                  <Alert color="red" variant="light" p="xs">
                    {downloadError}
                  </Alert>
                ) : null}
                {downloadMessage ? (
                  <Alert color="green" variant="light" p="xs">
                    {downloadMessage}
                  </Alert>
                ) : null}
              </Stack>
            </Paper>
          ) : null}

          {images.data && pageImages.length === 0 ? (
            <Paper withBorder radius="md" p="xl">
              <Center>
                <Stack gap="xs" align="center">
                  <Text fw={700}>Aucune image pour cette période</Text>
                  <Text size="sm" c="dimmed" ta="center">
                    Cette caméra n'a pas transmis d'image sur la période sélectionnée, ou les images
                    ne sont plus conservées.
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
                  selectable
                  selected={selectedImages.has(image.id)}
                  onSelect={handleSelectImage}
                  selectionDisabled={selectionLimitReached}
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
            setViewerIndex((current) => (current === null ? null : Math.max(0, current - 1)))
          }
          onNext={() =>
            setViewerIndex((current) =>
              current === null ? null : Math.min(pageImages.length - 1, current + 1),
            )
          }
          onDownload={downloadImage}
        />
      ) : null}
    </Stack>
  );
}

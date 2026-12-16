import { Box, Checkbox, Text, UnstyledButton } from "@mantine/core";
import { formatShortDateTime, formatTime } from "../../../lib/format";
import type { PortalImage } from "../types";
import { CameraImage } from "./CameraImage";

interface GalleryImageCardProps {
  image: PortalImage;
  onOpen: (image: PortalImage) => void;
  compact?: boolean;
  selected?: boolean;
  onSelect?: (image: PortalImage, selected: boolean) => void;
  selectable?: boolean;
  selectionDisabled?: boolean;
}

export function GalleryImageCard({
  image,
  onOpen,
  compact = false,
  selected = false,
  onSelect,
  selectable = false,
  selectionDisabled = false,
}: GalleryImageCardProps) {
  return (
    <Box style={{ position: "relative" }}>
      <UnstyledButton
        onClick={() => onOpen(image)}
        aria-label={`Ouvrir l'image du ${formatShortDateTime(image.capturedAt)}`}
        style={{
          display: "block",
          width: "100%",
          borderRadius: 8,
          outline: selected ? "2px solid var(--mantine-color-blue-6)" : undefined,
          outlineOffset: 2,
        }}
      >
        <Box
          style={{
            position: "relative",
            aspectRatio: "16 / 9",
            overflow: "hidden",
            borderRadius: 8,
            border: "1px solid var(--mantine-color-gray-3)",
          }}
        >
          <CameraImage
            imageId={image.id}
            alt={`${image.cameraName}, ${formatShortDateTime(image.capturedAt)}`}
          />
          <Box
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, rgba(0,0,0,0) 55%, rgba(0,0,0,0.68) 100%)",
            }}
          />
          <Text
            size="xs"
            c="white"
            fw={600}
            style={{
              position: "absolute",
              left: 7,
              right: 7,
              bottom: 5,
              fontSize: compact ? 9 : 10,
              lineHeight: 1.2,
            }}
          >
            {compact ? formatTime(image.capturedAt) : formatShortDateTime(image.capturedAt)}
          </Text>
        </Box>
      </UnstyledButton>

      {selectable ? (
        <Checkbox
          checked={selected}
          onChange={(event) => onSelect?.(image, event.currentTarget.checked)}
          disabled={selectionDisabled && !selected}
          aria-label={`Sélectionner l'image du ${formatShortDateTime(image.capturedAt)}`}
          style={{
            position: "absolute",
            top: 8,
            left: 8,
            zIndex: 1,
            background: "var(--mantine-color-body)",
            borderRadius: 4,
            padding: 2,
          }}
        />
      ) : null}
    </Box>
  );
}

import { Box, Text, UnstyledButton } from "@mantine/core";
import { formatShortDateTime, formatTime } from "../../../lib/format";
import type { PortalImage } from "../types";
import { ScenePlaceholder } from "./ScenePlaceholder";

interface GalleryImageCardProps {
  image: PortalImage;
  onOpen: (image: PortalImage) => void;
  compact?: boolean;
}

export function GalleryImageCard({
  image,
  onOpen,
  compact = false,
}: GalleryImageCardProps) {
  return (
    <UnstyledButton
      onClick={() => onOpen(image)}
      aria-label={`Ouvrir l'image du ${formatShortDateTime(image.capturedAt)}`}
      style={{ display: "block", width: "100%", borderRadius: 8 }}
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
        <ScenePlaceholder cameraId={image.cameraId} seed={image.id} />
        <Box
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(180deg, rgba(0,0,0,0) 55%, rgba(0,0,0,0.68) 100%)",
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
          {compact
            ? formatTime(image.capturedAt)
            : formatShortDateTime(image.capturedAt)}
        </Text>
      </Box>
    </UnstyledButton>
  );
}

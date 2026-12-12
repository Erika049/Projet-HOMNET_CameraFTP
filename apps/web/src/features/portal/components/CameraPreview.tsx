import { Box, Text } from "@mantine/core";
import { formatShortDateTime } from "../../../lib/format";
import type { PortalCamera } from "../types";

const GRADIENTS = [
  "linear-gradient(180deg, #a9c7e8 0%, #a9c7e8 58%, #6d5a45 58%, #6d5a45 100%)",
  "linear-gradient(180deg, #b7d3ec 0%, #b7d3ec 55%, #4f7f3f 55%, #4f7f3f 100%)",
  "linear-gradient(180deg, #101a2e 0%, #1d2a44 100%)",
  "linear-gradient(180deg, #d8c9b4 0%, #d8c9b4 58%, #6b543f 58%, #6b543f 100%)",
];

const EMPTY_BACKGROUND = "#e9ecef";
const FALLBACK_GRADIENT = "#dbe4ee";

function gradientFor(id: string): string {
  let hash = 0;
  for (const char of id) {
    hash = (hash + char.charCodeAt(0)) % GRADIENTS.length;
  }
  return GRADIENTS[hash] ?? FALLBACK_GRADIENT;
}

interface CameraPreviewProps {
  camera: PortalCamera;
  height?: number;
  showTimestamp?: boolean;
}

export function CameraPreview({ camera, height = 140, showTimestamp = true }: CameraPreviewProps) {
  const timestamp =
    camera.hasImages && camera.lastImageAt
      ? formatShortDateTime(camera.lastImageAt)
      : "Aucune image";

  return (
    <Box
      style={{
        position: "relative",
        height,
        overflow: "hidden",
        borderRadius: 8,
        background: camera.hasImages ? gradientFor(camera.id) : EMPTY_BACKGROUND,
      }}
    >
      {showTimestamp ? (
        <Box
          style={{
            position: "absolute",
            left: 8,
            bottom: 8,
            backgroundColor: "rgba(2, 12, 27, 0.72)",
            borderRadius: 4,
            padding: "2px 8px",
          }}
        >
          <Text size="xs" fw={600} c="white">
            {timestamp}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}

import { useId } from "react";

const PALETTES = [
  {
    skyTop: "#7fb7ea",
    skyBottom: "#dcecfb",
    sun: "#ffe7a8",
    ground: "#7d705d",
    building: "#55606d",
  },
  {
    skyTop: "#9ec4e6",
    skyBottom: "#eef5fc",
    sun: "#fff0c2",
    ground: "#6f7c56",
    building: "#4f5a62",
  },
  {
    skyTop: "#5f88b5",
    skyBottom: "#cfe1f2",
    sun: "#ffd98a",
    ground: "#6b5a45",
    building: "#3f4a56",
  },
  {
    skyTop: "#c4d6e8",
    skyBottom: "#f3f7fb",
    sun: "#fff4d1",
    ground: "#85745c",
    building: "#5d6872",
  },
] as const;

function hashString(value: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

interface ScenePlaceholderProps {
  cameraId: string;
  seed: string;
}

export function ScenePlaceholder({ cameraId, seed }: ScenePlaceholderProps) {
  const reactId = useId();
  const gradientId = `scene-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const hash = hashString(`${cameraId}:${seed}`);
  const palette = PALETTES[hash % PALETTES.length] ?? PALETTES[0];
  const sunX = 50 + (hash % 220);
  const sunY = 22 + (hash % 30);
  const sunRadius = 12 + (hash % 6);
  const cloudShift = hash % 40;
  const craneTop = 48 + (hash % 12);

  return (
    <svg
      viewBox="0 0 320 180"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Image simulée de la caméra"
      style={{ display: "block", width: "100%", height: "100%" }}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={palette.skyTop} />
          <stop offset="100%" stopColor={palette.skyBottom} />
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill={`url(#${gradientId})`} />
      <circle cx={sunX} cy={sunY} r={sunRadius} fill={palette.sun} opacity={0.92} />
      <g fill="white" opacity={0.35}>
        <ellipse cx={60 + cloudShift} cy={40} rx={30} ry={8} />
        <ellipse cx={78 + cloudShift} cy={34} rx={20} ry={7} />
        <ellipse cx={230 - cloudShift} cy={58} rx={26} ry={7} />
      </g>
      <rect y="128" width="320" height="52" fill={palette.ground} />
      <rect y="120" width="320" height="10" fill={palette.building} opacity={0.35} />
      <g fill={palette.building}>
        <rect
          x={18 + (hash % 20)}
          y={86 + (hash % 12)}
          width={58}
          height={44}
          opacity={0.85}
        />
        <rect
          x={96 + (hash % 14)}
          y={70 + (hash % 18)}
          width={42}
          height={60}
          opacity={0.7}
        />
        <rect
          x={210 - (hash % 18)}
          y={94 + (hash % 10)}
          width={72}
          height={36}
          opacity={0.8}
        />
      </g>
      <g fill="#f6e6b4" opacity={0.55}>
        <rect x={28 + (hash % 18)} y={94 + (hash % 10)} width={5} height={5} />
        <rect x={44 + (hash % 18)} y={94 + (hash % 10)} width={5} height={5} />
        <rect x={106 + (hash % 12)} y={80 + (hash % 14)} width={5} height={5} />
        <rect x={226 - (hash % 14)} y={102 + (hash % 8)} width={5} height={5} />
      </g>
      <g stroke="#39424b" strokeWidth="3" strokeLinecap="round" fill="none">
        <path d={`M250 128 V${craneTop} H${292 - (hash % 10)}`} />
        <path d={`M250 ${craneTop} H${214 + (hash % 10)}`} />
        <path d={`M250 ${craneTop} L${270 - (hash % 8)} ${78 + (hash % 8)}`} />
      </g>
      <rect x="244" y="122" width="12" height="12" fill="#39424b" />
    </svg>
  );
}

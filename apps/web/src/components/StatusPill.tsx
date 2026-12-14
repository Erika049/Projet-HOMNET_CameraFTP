/**
 * Pilule de statut aux couleurs exactes de la charte HOMNET (maquettes) :
 * pastille arrondie + point coloré, texte 11px/600.
 */
export type StatusPillTone =
  | "visible"
  | "masked"
  | "info"
  | "protected"
  | "warning"
  | "danger";

const TONES: Record<StatusPillTone, { text: string; bg: string; dot: string }> = {
  visible: { text: "#166534", bg: "#F0FDF4", dot: "#22C55E" },
  masked: { text: "#475569", bg: "#F1F5F9", dot: "#64748B" },
  info: { text: "#1D4ED8", bg: "#EFF6FF", dot: "#3B82F6" },
  protected: { text: "#166534", bg: "#F0FDF4", dot: "#22C55E" },
  warning: { text: "#B45309", bg: "#FFFBEB", dot: "#F59E0B" },
  danger: { text: "#B91C1C", bg: "#FEF2F2", dot: "#EF4444" },
};

export function StatusPill({ tone, children }: { tone: StatusPillTone; children: string }) {
  const c = TONES[tone];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "4px 10px",
        borderRadius: 12,
        fontSize: 11,
        fontWeight: 600,
        whiteSpace: "nowrap",
        background: c.bg,
        color: c.text,
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: "50%",
          background: c.dot,
          display: "inline-block",
          flexShrink: 0,
        }}
      />
      {children}
    </span>
  );
}

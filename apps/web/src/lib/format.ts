const LOCALE = "fr-FR";
const BYTE_UNITS = ["o", "Ko", "Mo", "Go", "To", "Po"] as const;

function toDate(iso: string): Date | null {
  const value = new Date(iso);
  return Number.isNaN(value.getTime()) ? null : value;
}

export function formatDate(iso: string): string {
  const value = toDate(iso);
  if (!value) return "—";
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "short" }).format(value);
}

export function formatDateTime(iso: string): string {
  const value = toDate(iso);
  if (!value) return "—";
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: "short", timeStyle: "medium" }).format(value);
}

export function formatShortDateTime(iso: string): string {
  const value = toDate(iso);
  if (!value) return "—";
  return new Intl.DateTimeFormat(LOCALE, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(value);
}

export function formatTime(iso: string): string {
  const value = toDate(iso);
  if (!value) return "—";
  return new Intl.DateTimeFormat(LOCALE, { timeStyle: "medium" }).format(value);
}

export function formatTimeShort(iso: string): string {
  const value = toDate(iso);
  if (!value) return "—";
  return new Intl.DateTimeFormat(LOCALE, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(value);
}

export function formatLongDate(iso: string): string {
  const value = toDate(iso);
  if (!value) return "—";
  return new Intl.DateTimeFormat(LOCALE, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(value);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat(LOCALE).format(value);
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours} h ${`${minutes}`.padStart(2, "0")} min`;
  }
  return `${minutes} min ${`${seconds}`.padStart(2, "0")} s`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 o";
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), BYTE_UNITS.length - 1);
  const unit = BYTE_UNITS[exponent] ?? "o";
  const value = bytes / 1024 ** exponent;
  const formatter = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: value >= 10 ? 0 : 1 });
  return `${formatter.format(value)} ${unit}`;
}

export function formatFrequencyLabel(seconds: number): string {
  const normalized = Math.max(1, Math.round(seconds));
  return normalized === 1 ? "1 image / s" : `1 image / ${normalized} s`;
}

interface DurationParts {
  seconds: number;
  minutes: number;
  hours: number;
  days: number;
}

function durationParts(iso: string, now: Date): DurationParts | null {
  const value = toDate(iso);
  if (!value) return null;
  const diff = Math.max(0, now.getTime() - value.getTime());
  const seconds = Math.floor(diff / 1000);
  return {
    seconds,
    minutes: Math.floor(seconds / 60),
    hours: Math.floor(seconds / 3600),
    days: Math.floor(seconds / 86400),
  };
}

export function formatElapsed(iso: string, now: Date = new Date()): string {
  const parts = durationParts(iso, now);
  if (!parts) return "—";
  if (parts.seconds < 60) return `${parts.seconds} s`;
  if (parts.minutes < 60) return `${parts.minutes} min`;
  if (parts.hours < 24) {
    const minutes = parts.minutes % 60;
    return minutes > 0 ? `${parts.hours} h ${minutes}` : `${parts.hours} h`;
  }
  return `${parts.days} j`;
}

export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const parts = durationParts(iso, now);
  if (!parts) return "date inconnue";
  if (parts.seconds < 5) return "à l'instant";
  return `il y a ${formatElapsed(iso, now)}`;
}

export function formatPercentDelta(current: number, previous: number): string | null {
  if (previous <= 0) return null;
  const delta = Math.round(((current - previous) / previous) * 100);
  const sign = delta > 0 ? "+" : "";
  return `${sign}${formatNumber(delta)} %`;
}

export type PeriodPreset = "today" | "yesterday" | "week" | "month" | "custom";

export interface DateRange {
  from: Date;
  to: Date;
}

export function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function endOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(23, 59, 59, 999);
  return copy;
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function toDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toTimeInputValue(date: Date): string {
  const hours = `${date.getHours()}`.padStart(2, "0");
  const minutes = `${date.getMinutes()}`.padStart(2, "0");
  return `${hours}:${minutes}`;
}

export function combineDateAndTime(dateValue: string, timeValue: string): Date | null {
  const date = parseDateInput(dateValue);
  const match = /^(\d{2}):(\d{2})$/.exec(timeValue);
  if (!date || !match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;

  const combined = new Date(date);
  combined.setHours(hours, minutes, 0, 0);
  return combined;
}

export function getDisplayTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "heure locale";
}

export function parseDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);

  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }

  return date;
}

export function resolvePeriodRange(
  preset: PeriodPreset,
  customFrom: string,
  customTo: string,
  now: Date = new Date(),
): DateRange | null {
  if (preset === "today") {
    return { from: startOfDay(now), to: endOfDay(now) };
  }

  if (preset === "yesterday") {
    const yesterday = addDays(now, -1);
    return { from: startOfDay(yesterday), to: endOfDay(yesterday) };
  }

  if (preset === "week") {
    return { from: startOfDay(addDays(now, -6)), to: endOfDay(now) };
  }

  if (preset === "month") {
    return { from: startOfDay(addDays(now, -29)), to: endOfDay(now) };
  }

  const from = parseDateInput(customFrom);
  const to = parseDateInput(customTo);
  if (!from || !to || from.getTime() > to.getTime()) return null;

  return { from: startOfDay(from), to: endOfDay(to) };
}

/** Formatage des dates en heure de Douala (docs/conventions.md §1). */
const TZ = "Africa/Douala";

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  const date = d.toLocaleDateString("fr-FR", { timeZone: TZ });
  const time = d.toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  return `${date} ${time}`;
}

export function formatDateTimeSeconds(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString("fr-FR", { timeZone: TZ })} ${d.toLocaleTimeString("fr-FR", { timeZone: TZ })}`;
}

export function formatDate(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleDateString("fr-FR", { timeZone: TZ }) : "-";
}

export function formatShort(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("fr-FR", { timeZone: TZ, day: "2-digit", month: "2-digit" });
  const time = d.toLocaleTimeString("fr-FR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  return `${date} ${time}`;
}

/** +237699123456 → +237 6 99 12 34 56 */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "-";
  const m = /^\+237(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(phone);
  return m ? `+237 ${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]}` : phone;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

export function secondsUntil(iso: string, now: number): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000));
}

export function mmss(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Montant d'abonnement en francs CFA : 150000 → « 150 000 FCFA » ; null → « Non renseigné ». */
export function formatPrice(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "Non renseigné";
  return `${new Intl.NumberFormat("fr-FR").format(amount)} FCFA`;
}

/** Jour calendaire de Douala (AAAA-MM-JJ), valeur d'un champ date. */
export function doualaDay(date: Date = new Date()): string {
  return new Date(date.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

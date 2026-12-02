import type { TournamentStatus } from "@/domain/tournament/status";

/** Statuts affichés dans « Tournois à venir » : ni brouillon, ni terminé, ni archivé. */
export const UPCOMING_STATUSES = [
  "registration_open",
  "registration_closed",
  "in_progress",
] as const satisfies readonly TournamentStatus[];

const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
const longDay = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" });
const shortMonth = new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" });

const utcDate = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

/** Date du jour à Paris, au format `AAAA-MM-JJ`. */
export function parisToday(now: Date): string {
  return parisDay.format(now);
}

/** « 23 avril 2027 » ou « du 23 avril 2027 au 25 avril 2027 ». */
export function publicPeriod(startsOn: string, endsOn: string): string {
  const start = longDay.format(utcDate(startsOn));
  return startsOn === endsOn ? start : `du ${start} au ${longDay.format(utcDate(endsOn))}`;
}

/** Pastille de date : jour sur deux chiffres et mois abrégé (« 03 », « avr. »). */
export function dateBadge(ymd: string): { day: string; month: string } {
  return { day: ymd.slice(8, 10), month: shortMonth.format(utcDate(ymd)) };
}

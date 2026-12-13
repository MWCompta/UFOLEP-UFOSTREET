/**
 * Écran géant (spec § 5.4) : vues tournantes, podium, derniers résultats et
 * prochain évènement, calculés sans React à partir des lectures du navigateur ;
 * et projection de l'instantané publié envoyée par la page (aucun calcul serveur).
 */
import type { SlotRef } from "@/domain/live/clock";
import { shiftSnapshot, type DayDelay } from "@/domain/live/shift";
import type { StandingRow, StandingsSnapshot } from "@/domain/ranking/standings";
import { standingsSnapshot } from "@/lib/results/public-standings";
import type { PublicResults } from "@/lib/results/schemas";
import type { PublishedSchedule } from "@/lib/schedule/published";

/** Équipes par page de classement [Proposition]. */
export const SCREEN_ROWS_PER_PAGE = 10;
/** Durée d'une vue en défilement automatique [Proposition]. */
export const ROTATION_MS = 15_000;
/** Nombre de derniers résultats affichés. */
export const RECENT_LIMIT = 10;

export type ScreenView =
  | { kind: "standings"; categoryId: string; page: number; pages: number }
  | { kind: "recent" }
  | { kind: "next" };

/**
 * Vues du défilement : une par page de classement de chaque catégorie (catégorie
 * sans équipe classée ignorée), puis derniers résultats, puis prochain évènement.
 */
export function screenViews(input: {
  categories: { id: string; label: string }[];
  standings: Record<string, StandingRow[]>;
  rowsPerPage: number;
}): ScreenView[] {
  const views: ScreenView[] = [];
  for (const c of input.categories) {
    const count = input.standings[c.id]?.length ?? 0;
    const pages = Math.ceil(count / input.rowsPerPage);
    for (let page = 1; page <= pages; page++) views.push({ kind: "standings", categoryId: c.id, page, pages });
  }
  views.push({ kind: "recent" }, { kind: "next" });
  return views;
}

/** Podium de chaque catégorie : rang ≤ 3, ex æquo inclus. */
export function podiumRows(standings: Record<string, StandingRow[]>): Record<string, StandingRow[]> {
  return Object.fromEntries(Object.entries(standings).map(([id, rows]) => [id, rows.filter((r) => r.rank <= 3)]));
}

type PublicResult = PublicResults["results"][number];

/**
 * Derniers résultats saisis : créneau le plus récent d'abord, puis saisie la plus
 * récente ; résultats des ateliers fermés exclus (ils ne comptent plus).
 */
export function recentScreenResults<R extends PublicResult>(input: {
  results: R[];
  closedWorkshopIds: string[];
  slotStart: (r: R) => string;
  limit: number;
}): R[] {
  const closed = new Set(input.closedWorkshopIds);
  const start = (r: R) => Date.parse(input.slotStart(r)) || 0;
  return input.results
    .filter((r) => !closed.has(r.workshopId))
    .sort((a, b) => start(b) - start(a) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, input.limit);
}

/** Entrée du déroulé lue par l'écran (libellé et horaires prévus). */
export type ScreenTimelineEntry = {
  dayIndex: number;
  round: number | null;
  breakIndex: number | null;
  label: string;
  start: string;
  end: string;
};

const slotOf = (e: ScreenTimelineEntry): SlotRef =>
  e.round !== null
    ? { dayIndex: e.dayIndex, kind: "round", round: e.round, breakIndex: null }
    : { dayIndex: e.dayIndex, kind: "break", round: null, breakIndex: e.breakIndex };

const sameSlot = (a: SlotRef, b: SlotRef) =>
  a.dayIndex === b.dayIndex && a.kind === b.kind && a.round === b.round && a.breakIndex === b.breakIndex;

/**
 * Prochain évènement : premier créneau du déroulé (ordre publié) pas encore lancé
 * dont la fin, décalée du retard, n'est pas passée. Début décalé (`start`) et prévu
 * (`plannedStart`) ; null quand il n'y a plus rien.
 */
export function nextEvent(input: {
  timeline: ScreenTimelineEntry[];
  delays: DayDelay[];
  launched: SlotRef[];
  now: Date;
}): { label: string; dayIndex: number; start: string; plannedStart: string } | null {
  const shifted = shiftSnapshot({ timeline: input.timeline, matches: [] }, input.delays).timeline ?? input.timeline;
  const now = input.now.getTime();
  for (let i = 0; i < input.timeline.length; i++) {
    const planned = input.timeline[i];
    const entry = shifted[i];
    if (input.launched.some((l) => sameSlot(l, slotOf(planned)))) continue;
    if (Date.parse(entry.end) <= now) continue;
    return { label: planned.label, dayIndex: planned.dayIndex, start: entry.start, plannedStart: planned.start };
  }
  return null;
}

/** Ce que l'écran lit de l'instantané publié (envoyé au navigateur ; aucune donnée de joueur·se). */
export type ScreenData = {
  name: string;
  standings: StandingsSnapshot;
  timeline: ScreenTimelineEntry[];
  days: { dayIndex: number; date: string }[];
  workshops: { id: string; label: string }[];
};

/** Projection de l'instantané publié : simple copie des champs utiles, sans calcul. */
export function screenData(name: string, snapshot: PublishedSchedule["snapshot"]): ScreenData {
  return {
    name,
    standings: standingsSnapshot(snapshot),
    timeline: snapshot.timeline.map((e) => ({
      dayIndex: e.dayIndex,
      round: e.round,
      breakIndex: e.breakIndex,
      label: e.label,
      start: e.start,
      end: e.end,
    })),
    days: snapshot.days.map((d) => ({ dayIndex: d.dayIndex, date: d.date })),
    workshops: snapshot.workshops.map((w) => ({ id: w.id, label: w.label })),
  };
}

/**
 * Écran géant (spec § 5.4) : vues tournantes, podium, derniers résultats et
 * prochain évènement, calculés sans React à partir des lectures du navigateur ;
 * et projection de l'instantané publié envoyée par la page (aucun calcul serveur).
 */
import type { LiveState, SlotRef } from "@/domain/live/clock";
import { PLAY_ENDED_SECONDS } from "@/domain/live/clock";
import type { PublicFinals } from "@/lib/finals/schemas";
import { bracketView, categoryFinalStandings, finalsState, placeLabel, type FinalMatchCard } from "@/lib/finals/views";
import type { PublicLive } from "@/lib/live/schemas";
import { shiftSnapshot, type DayDelay } from "@/domain/live/shift";
import { filterByCategory, type StandingRow, type StandingsSnapshot, type TieBreaker } from "@/domain/ranking/standings";
import type { PlayGroup } from "@/domain/schedule/groups";
import { standingsSnapshot } from "@/lib/results/public-standings";
import { categoryTags } from "@/lib/results/standings-tables";
import type { PublicResults } from "@/lib/results/schemas";
import type { PublishedSchedule } from "@/lib/schedule/published";

/** Équipes par page de classement [Proposition]. */
export const SCREEN_ROWS_PER_PAGE = 10;
/** Durée d'une vue en défilement automatique [Proposition]. */
export const ROTATION_MS = 15_000;
/** Nombre de derniers résultats affichés. */
export const RECENT_LIMIT = 10;

export type ScreenView =
  | { kind: "standings"; groupId: string; page: number; pages: number }
  | { kind: "recent" }
  | { kind: "challenges" }
  | { kind: "next" };

/**
 * Vues du défilement : une par page du classement de chaque groupe de rencontre (`standingsGroups` :
 * la catégorie pour un groupe seul ; groupe sans équipe classée ignoré), puis derniers résultats,
 * défis du tournoi (module 8 § 10), puis prochain évènement.
 */
export function screenViews(input: {
  groups: { id: string; label: string }[];
  standings: Record<string, StandingRow[]>;
  rowsPerPage: number;
}): ScreenView[] {
  const views: ScreenView[] = [];
  for (const g of input.groups) {
    const count = input.standings[g.id]?.length ?? 0;
    const pages = Math.ceil(count / input.rowsPerPage);
    for (let page = 1; page <= pages; page++) views.push({ kind: "standings", groupId: g.id, page, pages });
  }
  views.push({ kind: "recent" }, { kind: "challenges" }, { kind: "next" });
  return views;
}

/** Ligne du podium : classement préliminaire (points) ou final (place, ex æquo ; sans points). */
export type PodiumRow = {
  teamId: string;
  /** Catégorie de l'équipe (badge sur le podium d'un groupe fusionné jusqu'à la fin). */
  categoryId: string;
  number: number | null;
  name: string;
  place: number;
  /** « 1er », « 2e », « 3e ex æquo »… */
  label: string;
  /** Points préliminaires ; null pour un classement final (les places viennent de la phase finale). */
  points: number | null;
};

/**
 * Classement de chaque unité de qualification, d'après le classement par groupe : le groupe (seul, ou
 * fusionné jusqu'à la fin), sinon chacune de ses catégories (`filterByCategory`, rangs dans la catégorie).
 */
function unitStandings(standings: Record<string, StandingRow[]>, groups: PlayGroup[]): [string, StandingRow[]][] {
  return Object.entries(standings).flatMap(([groupId, rows]): [string, StandingRow[]][] => {
    const group = groups.find((g) => g.id === groupId);
    if (!group || group.finalsMerged || group.categoryIds.length < 2) return [[groupId, rows]];
    return group.categoryIds.map((c) => [c, filterByCategory(rows, c)]);
  });
}

/**
 * Podium de chaque unité de qualification (indexé par unité : catégorie, ou groupe fusionné jusqu'à
 * la fin ; `groups` : groupes de plusieurs catégories, ceux de `public_finals` par défaut) : place ≤ 3,
 * ex æquo inclus. Classement final (places de la phase finale) quand les finales de l'unité sont
 * terminées, sinon classement préliminaire (rang).
 */
export function podiumRows(
  standings: Record<string, StandingRow[]>,
  finals: PublicFinals | null = null,
  tieBreakers: TieBreaker[] = [],
  groups: PlayGroup[] = finals?.groups ?? [],
): Record<string, PodiumRow[]> {
  return Object.fromEntries(
    unitStandings(standings, groups).map(([id, rows]): [string, PodiumRow[]] => {
      const cat = finals?.categories.find((c) => c.categoryId === id);
      if (finals && finalsState(cat) === "done") {
        return [
          id,
          categoryFinalStandings(rows, cat, finals, tieBreakers)
            .filter((r) => r.finalPlace <= 3)
            .map((r) => ({
              teamId: r.teamId,
              categoryId: r.categoryId,
              number: r.number,
              name: r.name,
              place: r.finalPlace,
              label: placeLabel(r.finalPlace, r.tied),
              points: null,
            })),
        ];
      }
      return [
        id,
        rows
          .filter((r) => r.rank <= 3)
          .map((r) => ({
            teamId: r.teamId,
            categoryId: r.categoryId,
            number: r.number,
            name: r.name,
            place: r.rank,
            label: placeLabel(r.rank, false),
            points: r.points,
          })),
      ];
    }),
  );
}

/**
 * Mode « Phase finale » de l'écran : rencontres des périodes lancées ensemble (créneau `final` en
 * cours ou en pause), sinon tableau de la première unité non terminée, sinon (toutes terminées)
 * celui de la dernière unité qualifiée ; null quand aucune unité n'est qualifiée. `categoryId` :
 * identifiant de l'unité (catégorie, ou groupe fusionné jusqu'à la fin), comme dans `public_finals`.
 */
export function finalsScreenView(
  finals: PublicFinals,
  live: PublicLive,
  /** Catégories de l'instantané : badges des équipes d'un groupe fusionné (`bracketView`). */
  categories: StandingsSnapshot["categories"] = [],
): { mode: "live"; matches: FinalMatchCard[] } | { mode: "bracket"; categoryId: string } | null {
  const { slot, status, finalSlots } = live.state;
  if (slot?.kind === "final" && (status === "running" || status === "paused")) {
    const cards = new Map<string, FinalMatchCard>();
    const tags = categoryTags(categories);
    for (const cat of finals.categories)
      for (const r of bracketView(cat, finals, tags).rounds) for (const c of r.matches) cards.set(c.id, c);
    const matches: FinalMatchCard[] = [];
    for (const s of finalSlots) {
      const card = cards.get(s.matchId);
      if (card && !matches.includes(card)) matches.push(card);
    }
    if (matches.length > 0) return { mode: "live", matches };
  }
  const qualified = finals.categories.filter((c) => finalsState(c) !== "none");
  const target = qualified.find((c) => finalsState(c) === "in_progress") ?? qualified[qualified.length - 1];
  return target ? { mode: "bracket", categoryId: target.categoryId } : null;
}

/** Une période de phase finale vient de se terminer (alerte « Fin de la période » ; jamais de passage automatique). */
export function finalPeriodJustEnded(state: LiveState, now: Date): boolean {
  if (state.slot?.kind !== "final" || state.status !== "running" || !state.startedAt) return false;
  const over = Date.parse(state.startedAt) + (state.pausedSeconds + state.slotSeconds) * 1000;
  const elapsed = (now.getTime() - over) / 1000;
  return elapsed >= 0 && elapsed < PLAY_ENDED_SECONDS;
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

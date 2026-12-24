/**
 * Résultats de clôture (spec module 6a § 5.0, § 5.1, § 5.3) : unités de classement (catégorie, ou
 * groupe fusionné jusqu'à la fin) avec leur complétude, podium et classement final ; propositions de
 * qualification nationale par catégorie ; liste des rencontres jouées. Fonction pure, composée des
 * calculs existants (classement préliminaire, phase finale, podium) : aucune règle de classement ici.
 * Partagée par la page publique de résultats, l'avertissement de fin de tournoi, les exports et le
 * palmarès.
 */
import type { DayDelay } from "@/domain/live/shift";
import {
  computeStandings,
  filterByCategory,
  REST_POINTS,
  type StandingRow,
  type TieBreaker,
} from "@/domain/ranking/standings";
import type { FinalsFormat } from "@/domain/tournament/finals";
import type { PublicFinalMatch, PublicFinals } from "@/lib/finals/schemas";
import { bracketView, finalsState, qualificationUnits } from "@/lib/finals/views";
import { podiumRows, type PodiumRow } from "@/lib/live/screen-views";
import { shiftStandingsSnapshot, standingsSnapshot } from "@/lib/results/public-standings";
import type { PublicResults } from "@/lib/results/schemas";
import { groupStandingsView, snapshotPlayGroups, standingsGroups } from "@/lib/results/standings-tables";
import type { PublishedSchedule } from "@/lib/schedule/published";

/** Instantané publié tel que le lisent les pages publiques (`public_schedule`). */
export type ClosureSnapshot = PublishedSchedule["snapshot"];

/** Ce qui manque à une unité : rencontres préliminaires sans résultat, état de sa phase finale. */
export type UnitGaps = {
  missingMatches: number;
  /**
   * « none » : pas de phase finale au format du tournoi (« Aucune » ou « Personnalisé », non conduit
   * dans l'outil) ; « not_qualified » : prévue, pas de tableau.
   */
  finals: "none" | "not_qualified" | "in_progress" | "done";
};

export type ClosureRow = StandingRow & { finalPlace?: number; tied?: boolean };

/** Unité de classement : catégorie, ou groupe fusionné jusqu'à la fin (un seul podium). */
export type ClosureUnit = {
  id: string;
  /** Nom de la catégorie, ou du groupe (« Mixte + Féminine »). */
  label: string;
  categoryIds: string[];
  /** Toutes les rencontres préliminaires saisies et phase finale terminée (ou sans phase finale). */
  complete: boolean;
  gaps: UnitGaps;
  /**
   * Places ≤ 3 (ex æquo inclus) : phase finale si terminée, sinon classement préliminaire ; vide pour
   * une unité sans aucun résultat.
   */
  podium: PodiumRow[];
  /** Classement final (places de la phase finale terminée : `finalPlace`, `tied`), sinon préliminaire. */
  finalRows: ClosureRow[];
};

/**
 * Proposition de qualification nationale d'une catégorie : la mieux classée de la catégorie (hors
 * équipes forfait) au classement de son unité. `teamId` null : unité incomplète (`incomplete`),
 * égalité à la 1re place (`tie`), ou aucune équipe classée (`why` null).
 */
export type NationalProposal = { categoryId: string; teamId: string | null; why: "incomplete" | "tie" | null };

/** Rencontre jouée (préliminaire saisie, ou phase finale commencée). */
export type ClosureMatch = {
  phase: "preliminary" | "final";
  /** Tour de rotation, ou tour du tableau final ; null pour une rupture. */
  round: number | null;
  /** Atelier (première période pour la phase finale) ; null si inconnu. */
  workshop: string | null;
  /** Nom du groupe de rencontre (préliminaire) ou de l'unité (phase finale). */
  group: string;
  /** Nom de la rencontre finale (« Finale ») ou du bloc rupture ; null pour un tour de rotation. */
  label: string | null;
  /** `score` : score saisi (null : atelier sans score chiffré, ou phase finale sans période saisie). */
  teams: { name: string; score: number | null; forfeit: boolean }[];
  /**
   * Index dans `teams` de l'équipe gagnante. Préliminaire : duels seulement (deux équipes), null pour
   * un nul ou un atelier à plus de deux équipes (places, contrat). Phase finale : null tant qu'elle
   * n'est pas décidée, et pour un double forfait en poule (aucun vainqueur au classement de la poule).
   */
  winner: number | null;
  /**
   * Phase finale : manière dont la rencontre a été décidée (`public_finals.decidedBy` : score, rang
   * préliminaire, table, forfait) ; null pour une rencontre préliminaire ou non décidée.
   */
  decidedBy: PublicFinalMatch["decidedBy"];
};

export type Closure = { units: ClosureUnit[]; proposals: NationalProposal[]; matches: ClosureMatch[] };

export type ClosureInput = {
  snapshot: ClosureSnapshot;
  results: PublicResults;
  finals: PublicFinals | null;
  tieBreakers: TieBreaker[];
  /** Format de la phase finale (`tournaments.finals.format`) : « none » et « custom » = sans phase finale. */
  finalsFormat: FinalsFormat;
  /** Déroulé en direct (`public_live`) : retards (fins de tours, repos) et ateliers fermés, comme le classement public. */
  live?: { delays: DayDelay[]; closedWorkshopIds: string[] } | null;
  /** Heure du calcul (points de repos acquis à la fin du tour) ; maintenant par défaut. */
  now?: Date;
};

type Result = PublicResults["results"][number];

/**
 * Ce qui n'est pas terminé, par unité, pour l'avertissement de fin de tournoi (spec module 6a § 5.0) ;
 * vide si tout est joué. Une unité incomplète sans autre manque n'a aucune rencontre.
 */
export function finishWarnings(units: ClosureUnit[]): string[] {
  return units.flatMap((u) => {
    if (u.complete) return [];
    const { missingMatches, finals } = u.gaps;
    const gaps: string[] = [];
    if (missingMatches > 0) {
      gaps.push(`${missingMatches} ${missingMatches > 1 ? "rencontres" : "rencontre"} sans résultat`);
    }
    if (finals === "not_qualified") gaps.push("phase finale non qualifiée");
    if (finals === "in_progress") gaps.push("phase finale non terminée");
    if (gaps.length === 0) gaps.push("aucune rencontre");
    return gaps.map((gap) => `${u.label} : ${gap}`);
  });
}

/** Résultats, unités, podiums, propositions et rencontres d'un tournoi terminé. */
export function buildClosure(input: ClosureInput): Closure {
  const { snapshot, results, finals, tieBreakers } = input;
  const closed = new Set(input.live?.closedWorkshopIds ?? []);
  const base = standingsSnapshot(snapshot);
  const standings = computeStandings({
    snapshot: input.live ? shiftStandingsSnapshot(base, input.live.delays) : base,
    results: results.results,
    story: results.story,
    teamStatus: results.teamStatus,
    forfeitSince: results.forfeitSince,
    draws: results.draws,
    classicWorkshopIds: results.classicWorkshopIds,
    tieBreakers,
    bonus: results.bonus,
    closedWorkshopIds: [...closed],
    restPoints: REST_POINTS,
    now: input.now ?? new Date(),
  });

  const categories = base.categories;
  const playGroups = snapshotPlayGroups(categories, finals?.groups);
  const groups = standingsGroups(categories);
  const podiums = podiumRows(standings, finals, tieBreakers, playGroups);
  const { linked, extra } = linkResults(snapshot, results.results, closed);
  const teamCategory = new Map(snapshot.teams.map((t) => [t.teamId, t.categoryId]));

  const units = qualificationUnits(categories, playGroups).map((u): ClosureUnit => {
    const group = groups.find((g) => g.id === u.groupId) ?? { id: u.groupId, label: u.label, categoryIds: u.categoryIds };
    // Rencontres du groupe ; dans un groupe en première phase seulement, celles d'une équipe de la catégorie.
    const own = (teamIds: string[]) =>
      u.isGroup || group.categoryIds.length < 2 || teamIds.some((id) => u.categoryIds.includes(teamCategory.get(id) ?? ""));
    const missingMatches = snapshot.matches.filter(
      (m, i) =>
        m.groupId === u.groupId && !closed.has(m.workshopId) && !linked.has(i) && own(m.teams.map((t) => t.teamId)),
    ).length;
    const cat = finals?.categories.find((c) => c.categoryId === u.id);
    const state = finalsState(cat);
    // « Personnalisé » ne se qualifie pas dans l'outil : comme sans phase finale tant qu'il n'y a pas de tableau.
    const noFinals = input.finalsFormat === "none" || input.finalsFormat === "custom";
    const finalsGap: UnitGaps["finals"] = state !== "none" ? state : noFinals ? "none" : "not_qualified";
    // Aucun résultat (ni préliminaire, ni phase finale) : pas de podium (tout le monde serait 1er).
    const played =
      [...linked.values(), ...extra].some((r) => r.groupId === u.groupId && own(r.teams.map((t) => t.teamId))) ||
      (cat?.matches.some((m) => m.done || m.periods.some((p) => p.entered)) ?? false);
    const view = groupStandingsView({
      group,
      rows: standings[u.groupId] ?? [],
      filter: u.isGroup || group.categoryIds.length < 2 ? null : u.id,
      categories,
      finals,
      tieBreakers,
    });
    return {
      id: u.id,
      label: u.label,
      categoryIds: u.categoryIds,
      // Au moins une rencontre jouée : une unité sans rencontre ni phase finale n'est pas terminée.
      complete: played && missingMatches === 0 && (finalsGap === "none" || finalsGap === "done"),
      gaps: { missingMatches, finals: finalsGap },
      podium: played ? (podiums[u.id] ?? []) : [],
      finalRows: view.rows,
    };
  });

  const proposals = categories.map((c): NationalProposal => {
    const unit = units.find((u) => u.categoryIds.includes(c.id));
    if (!unit || !unit.complete) return { categoryId: c.id, teamId: null, why: "incomplete" };
    const rows = unit.categoryIds.length > 1 ? categoryRows(unit.finalRows, c.id) : unit.finalRows;
    const eligible = rows.filter((r) => !r.forfeit);
    if (eligible.length === 0) return { categoryId: c.id, teamId: null, why: null };
    const place = (r: ClosureRow) => r.finalPlace ?? r.rank;
    if (eligible.length > 1 && place(eligible[0]) === place(eligible[1])) {
      return { categoryId: c.id, teamId: null, why: "tie" };
    }
    return { categoryId: c.id, teamId: eligible[0].teamId, why: null };
  });

  return { units, proposals, matches: closureMatches(snapshot, finals, units, linked, extra) };
}

/**
 * Lignes d'une catégorie dans le classement d'un groupe fusionné : places du groupe (phase finale
 * terminée), sinon rangs renumérotés dans la catégorie (`filterByCategory`).
 */
function categoryRows(rows: ClosureRow[], categoryId: string): ClosureRow[] {
  if (rows.some((r) => r.finalPlace !== undefined)) return rows.filter((r) => r.categoryId === categoryId);
  return filterByCategory(rows, categoryId);
}

/**
 * Relie les résultats saisis aux rencontres de l'instantané (qui n'a pas d'identifiant de rencontre) :
 * même créneau, atelier et groupe, équipes du résultat toutes dans la rencontre. `linked` : index des
 * rencontres de l'instantané → résultat ; `extra` : résultats sans rencontre au planning (rencontres
 * libres d'une rupture). Ateliers fermés ignorés (leurs résultats ne comptent plus).
 */
function linkResults(
  snapshot: ClosureSnapshot,
  results: Result[],
  closed: Set<string>,
): { linked: Map<number, Result>; extra: Result[] } {
  const linked = new Map<number, Result>();
  const extra: Result[] = [];
  for (const r of results) {
    if (closed.has(r.workshopId)) continue;
    const ids = r.teams.map((t) => t.teamId);
    const i = snapshot.matches.findIndex(
      (m, idx) =>
        !linked.has(idx) &&
        m.phase === r.phase &&
        m.round === r.round &&
        (r.phase === "rotation" || m.breakIndex === r.breakIndex) &&
        m.workshopId === r.workshopId &&
        m.groupId === r.groupId &&
        ids.length === m.teams.length &&
        ids.every((id) => m.teams.some((t) => t.teamId === id)),
    );
    if (i >= 0) linked.set(i, r);
    else extra.push(r);
  }
  return { linked, extra };
}

/**
 * Rencontres jouées : préliminaires dans l'ordre du déroulé (tour ou bloc, puis ordre du planning),
 * puis phase finale de chaque unité (tours, puis ordre du tableau) dès qu'une période est saisie ou la
 * rencontre décidée.
 */
function closureMatches(
  snapshot: ClosureSnapshot,
  finals: PublicFinals | null,
  units: ClosureUnit[],
  linked: Map<number, Result>,
  extra: Result[],
): ClosureMatch[] {
  const teamName = new Map(snapshot.teams.map((t) => [t.teamId, t.name]));
  const workshop = new Map(snapshot.workshops.map((w) => [w.id, w.label]));
  const groupLabel = new Map(standingsGroups(snapshot.categories).map((g) => [g.id, g.label]));
  const slot = (r: Result) =>
    snapshot.timeline.findIndex((e) =>
      r.phase === "rotation" ? e.kind === "round" && e.round === r.round : e.kind !== "round" && e.breakIndex === r.breakIndex,
    );
  const ordered = [
    ...[...linked.entries()].sort(([a], [b]) => a - b).map(([, r]) => r),
    ...extra,
  ];
  const prelim = ordered
    .map((r, order) => ({ r, order, slot: slot(r) }))
    .sort((a, b) => (a.slot < 0 ? Infinity : a.slot) - (b.slot < 0 ? Infinity : b.slot) || a.order - b.order)
    .map(({ r, slot: s }): ClosureMatch => ({
      phase: "preliminary",
      round: r.phase === "rotation" ? r.round : null,
      workshop: workshop.get(r.workshopId) ?? null,
      group: groupLabel.get(r.groupId) ?? "",
      label: r.phase === "rupture" ? (snapshot.timeline[s]?.label ?? null) : null,
      teams: r.teams.map((t) => ({ name: teamName.get(t.teamId) ?? "Équipe", score: t.score, forfeit: t.forfeit })),
      winner: prelimWinner(r),
      decidedBy: null,
    }));

  const final: ClosureMatch[] = [];
  for (const u of units) {
    const cat = finals?.categories.find((c) => c.categoryId === u.id);
    if (!cat || !finals) continue;
    for (const round of bracketView(cat, finals).rounds) {
      for (const m of round.matches) {
        if (m.teamA === null || m.teamB === null) continue;
        const entered = m.periods.some((p) => p.entered);
        if (!entered && !m.done) continue;
        const wid = [...m.periods].sort((a, b) => a.idx - b.idx)[0]?.workshopId ?? null;
        const decidedBy = cat.matches.find((x) => x.id === m.id)?.decidedBy ?? null;
        // Double forfait : les deux équipes forfait ; en poule, aucun vainqueur (comme le classement de la poule).
        const doubleForfeit = decidedBy === "forfeit" && m.forfeitTeam === null;
        const forfeitOf = (team: string) => doubleForfeit || m.forfeitTeam === team;
        const winner = doubleForfeit && m.stage === "pool" ? null : m.winner;
        final.push({
          phase: "final",
          round: round.round,
          workshop: wid ? (workshop.get(wid) ?? null) : null,
          group: u.label,
          label: m.label,
          teams: [
            { name: teamName.get(m.teamA) ?? "Équipe", score: entered ? m.score.a : null, forfeit: forfeitOf(m.teamA) },
            { name: teamName.get(m.teamB) ?? "Équipe", score: entered ? m.score.b : null, forfeit: forfeitOf(m.teamB) },
          ],
          winner: winner === null ? null : winner === m.teamA ? 0 : winner === m.teamB ? 1 : null,
          decidedBy,
        });
      }
    }
  }
  return [...prelim, ...final];
}

/**
 * Gagnante d'un duel préliminaire (deux équipes) : celle au résultat « victoire » ; null pour un nul ou
 * un atelier à plus de deux équipes (places, contrat).
 */
function prelimWinner(r: Result): number | null {
  if (r.teams.length !== 2) return null;
  const wins = r.teams.flatMap((t, i) => (t.outcome === "win" ? [i] : []));
  return wins.length === 1 ? wins[0] : null;
}

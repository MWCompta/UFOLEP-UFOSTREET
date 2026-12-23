/**
 * Logique de la grille d'ajustement (tours × ateliers) : sélection au clic,
 * éditions qui en découlent, équipes au repos, lignes du déroulé et marques
 * de conflit. Fonctions pures, testées dans schedule-grid.test.ts.
 */
import type { Conflict } from "@/domain/schedule/conflicts";
import { moveMatch, pairWithRest, setRest, swapTeams } from "@/domain/schedule/edits";
import { computeTimeline } from "@/domain/schedule/timeline";
import type { BreakKind, PlannedMatch, ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";

export type GridContext = {
  /** Équipes planifiables (confirmées, présentes, forfaits déjà au planning). */
  teams: TeamRef[];
  workshops: WorkshopRef[];
  /** Toutes les équipes du tournoi, pour nommer une équipe qui n'est plus planifiable. */
  allTeams?: TeamRef[];
};

export type GridSelection =
  | { kind: "team"; round: number; teamId: string }
  | { kind: "match"; round: number; workshopId: string }
  | null;

export type GridTarget = { kind: "team"; round: number; teamId: string } | { kind: "cell"; round: number; workshopId: string };

/** Résultat d'un clic ou d'une action : brouillon (même référence si rien ne change), sélection, message à annoncer. */
export type GridStep = { draft: ScheduleDraft; selection: GridSelection; message: string | null };

const isRound = (m: PlannedMatch, round: number) => m.phase === "rotation" && m.round === round;

export const matchAt = (draft: ScheduleDraft, round: number, workshopId: string) =>
  draft.matches.find((m) => isRound(m, round) && m.workshopId === workshopId);

const playsIn = (draft: ScheduleDraft, round: number, teamId: string) =>
  draft.matches.some((m) => isRound(m, round) && m.teams.some((t) => t.teamId === teamId));

export function teamName(t: TeamRef | undefined): string {
  if (!t) return "Équipe inconnue";
  return t.number !== null ? `${t.name} (n° ${t.number})` : t.name;
}

function labeller(ctx: GridContext) {
  const byId = new Map([...(ctx.allTeams ?? []), ...ctx.teams].map((t) => [t.id, t]));
  const workshops = new Map(ctx.workshops.map((w) => [w.id, w]));
  return {
    team: (id: string) => teamName(byId.get(id)),
    workshop: (id: string) => workshops.get(id)?.label ?? "atelier inconnu",
    teamRef: (id: string) => byId.get(id),
  };
}

/** Journée d'un tour global. */
function dayOfRound(draft: ScheduleDraft, round: number) {
  let upTo = 0;
  for (const day of [...draft.days].sort((a, b) => a.dayIndex - b.dayIndex)) {
    upTo += day.roundCount;
    if (round <= upTo) return day;
  }
  return undefined;
}

/** Équipes planifiables au repos à ce tour (catégories jouant ce jour-là). */
export function restingTeams(draft: ScheduleDraft, round: number, ctx: GridContext): TeamRef[] {
  const day = dayOfRound(draft, round);
  const playing = new Set(draft.matches.filter((m) => isRound(m, round)).flatMap((m) => m.teams.map((t) => t.teamId)));
  return ctx.teams.filter(
    (t) => !playing.has(t.id) && (!day?.categoryIds || day.categoryIds.includes(t.categoryId)),
  );
}

/** Ateliers en rotation sans rencontre à ce tour. */
export function freeWorkshops(draft: ScheduleDraft, round: number, ctx: GridContext): WorkshopRef[] {
  return ctx.workshops.filter((w) => w.inRotation && !matchAt(draft, round, w.id));
}

/** Fait jouer une équipe au repos sur un atelier, avec le partenaire donné ou le premier au repos de son groupe. */
function pairOn(
  draft: ScheduleDraft,
  round: number,
  teamId: string,
  workshopId: string,
  ctx: GridContext,
  partnerId?: string,
): GridStep {
  const names = labeller(ctx);
  const team = names.teamRef(teamId);
  const partner =
    partnerId ?? restingTeams(draft, round, ctx).find((t) => t.id !== teamId && t.groupId === team?.groupId)?.id;
  if (!team || !partner) {
    // Groupe fusionné (plusieurs catégories parmi les équipes) : le partenaire se cherche dans tout le groupe.
    const merged =
      team !== undefined &&
      new Set([...(ctx.allTeams ?? []), ...ctx.teams].filter((t) => t.groupId === team.groupId).map((t) => t.categoryId))
        .size > 1;
    return {
      draft,
      selection: null,
      message: `Tour ${round} : aucune autre équipe ${merged ? "du groupe" : "de la catégorie"} de ${names.team(teamId)} n'est au repos.`,
    };
  }
  const next = pairWithRest(draft, round, teamId, workshopId, {
    partnerId: partner,
    groupId: team.groupId,
    teams: ctx.teams,
  });
  if (next === draft) return { draft, selection: null, message: `Tour ${round} : impossible de faire jouer ${names.team(teamId)}.` };
  return {
    draft: next,
    selection: null,
    message: `Tour ${round} : ${names.team(teamId)} et ${names.team(partner)} jouent sur ${names.workshop(workshopId)}.`,
  };
}

/** Traduit un clic dans la grille selon la sélection en cours. */
export function clickGrid(draft: ScheduleDraft, selection: GridSelection, target: GridTarget, ctx: GridContext): GridStep {
  const names = labeller(ctx);
  const unchanged = (message: string, next: GridSelection = null): GridStep => ({ draft, selection: next, message });

  const selectTeam = (round: number, teamId: string): GridStep =>
    unchanged(
      playsIn(draft, round, teamId)
        ? `${names.team(teamId)} sélectionnée (tour ${round}). Choisissez une autre équipe du même tour pour les échanger, ou « Mettre au repos ».`
        : `${names.team(teamId)} sélectionnée (tour ${round}, au repos). Choisissez une équipe du même tour pour les échanger, une case libre ou « Faire jouer ».`,
      { kind: "team", round, teamId },
    );
  const selectCell = (round: number, workshopId: string): GridStep =>
    matchAt(draft, round, workshopId)
      ? unchanged(
          `Rencontre du tour ${round} sur ${names.workshop(workshopId)} sélectionnée. Choisissez une autre case du même tour pour la déplacer ou l'échanger.`,
          { kind: "match", round, workshopId },
        )
      : unchanged("Case libre : sélectionnez d'abord une équipe au repos ou une rencontre.");

  if (!selection) return target.kind === "team" ? selectTeam(target.round, target.teamId) : selectCell(target.round, target.workshopId);

  if (selection.kind === "team") {
    if (target.kind === "team") {
      if (target.teamId === selection.teamId && target.round === selection.round) return unchanged("Sélection annulée.");
      if (target.round !== selection.round) return selectTeam(target.round, target.teamId);
      const round = target.round;
      const a = selection.teamId;
      const b = target.teamId;
      // Deux équipes au repos : elles jouent ensemble sur le premier atelier libre.
      if (!playsIn(draft, round, a) && !playsIn(draft, round, b)) {
        // Même groupe de rencontre exigé (catégories regroupées comprises).
        if (names.teamRef(a)?.groupId !== names.teamRef(b)?.groupId)
          return unchanged(`Tour ${round} : ${names.team(a)} et ${names.team(b)} sont de catégories différentes, elles ne peuvent pas jouer ensemble.`);
        const free = freeWorkshops(draft, round, ctx)[0];
        if (!free) return unchanged(`Tour ${round} : aucun atelier libre pour les faire jouer.`);
        return pairOn(draft, round, a, free.id, ctx, b);
      }
      const next = swapTeams(draft, round, a, b);
      if (next === draft) return unchanged(`Tour ${round} : échange impossible.`);
      return { draft: next, selection: null, message: `Tour ${round} : ${names.team(a)} et ${names.team(b)} échangées.` };
    }
    if (target.round !== selection.round || matchAt(draft, target.round, target.workshopId))
      return selectCell(target.round, target.workshopId);
    if (playsIn(draft, selection.round, selection.teamId))
      return unchanged(
        `${names.team(selection.teamId)} joue déjà à ce tour : sélectionnez sa rencontre pour la déplacer.`,
        selection,
      );
    return pairOn(draft, target.round, selection.teamId, target.workshopId, ctx);
  }

  // Rencontre sélectionnée.
  if (target.kind === "team") return selectTeam(target.round, target.teamId);
  if (target.round === selection.round && target.workshopId === selection.workshopId) return unchanged("Sélection annulée.");
  if (target.round !== selection.round)
    return matchAt(draft, target.round, target.workshopId)
      ? selectCell(target.round, target.workshopId)
      : unchanged("Une rencontre ne change pas de tour : choisissez une case du même tour.");
  const occupied = matchAt(draft, target.round, target.workshopId) !== undefined;
  const next = moveMatch(draft, selection.round, selection.workshopId, target.workshopId);
  if (next === draft) return unchanged(`Tour ${selection.round} : déplacement impossible.`);
  const from = names.workshop(selection.workshopId);
  const to = names.workshop(target.workshopId);
  return {
    draft: next,
    selection: null,
    message: occupied
      ? `Tour ${selection.round} : rencontre de ${from} échangée avec celle de ${to}.`
      : `Tour ${selection.round} : rencontre déplacée de ${from} vers ${to}.`,
  };
}

/** « Mettre au repos » : retire l'équipe de sa rencontre (une rencontre à une seule équipe disparaît). */
export function restTeam(draft: ScheduleDraft, round: number, teamId: string, ctx: GridContext): GridStep {
  const names = labeller(ctx);
  if (!playsIn(draft, round, teamId))
    return { draft, selection: null, message: `${names.team(teamId)} est déjà au repos au tour ${round}.` };
  const next = setRest(draft, round, teamId);
  if (next === draft) return { draft, selection: null, message: `Tour ${round} : impossible de mettre ${names.team(teamId)} au repos.` };
  return { draft: next, selection: null, message: `Tour ${round} : ${names.team(teamId)} passe au repos.` };
}

/** « Faire jouer » : premier atelier en rotation libre, partenaire au repos de la même catégorie. */
export function playTeam(draft: ScheduleDraft, round: number, teamId: string, ctx: GridContext): GridStep {
  const names = labeller(ctx);
  if (playsIn(draft, round, teamId)) return { draft, selection: null, message: `${names.team(teamId)} joue déjà au tour ${round}.` };
  const free = freeWorkshops(draft, round, ctx)[0];
  if (!free) return { draft, selection: null, message: `Tour ${round} : aucun atelier libre pour faire jouer ${names.team(teamId)}.` };
  return pairOn(draft, round, teamId, free.id, ctx);
}

export type GridRow =
  | { kind: "day"; dayIndex: number; date: string }
  | { kind: "round"; dayIndex: number; round: number; start: string; end: string }
  | { kind: "break"; dayIndex: number; breakIndex: number; breakKind: BreakKind; label: string; start: string; end: string };

/** Lignes de la grille dans l'ordre du déroulé : intertitre de jour, tours, blocs. */
export function gridRows(draft: ScheduleDraft): GridRow[] {
  const timeline = computeTimeline(draft);
  const rows: GridRow[] = [];
  for (const day of [...draft.days].sort((a, b) => a.dayIndex - b.dayIndex)) {
    rows.push({ kind: "day", dayIndex: day.dayIndex, date: day.date });
    for (const e of timeline) {
      if (e.dayIndex !== day.dayIndex) continue;
      if (e.kind === "round" && e.round !== undefined)
        rows.push({ kind: "round", dayIndex: e.dayIndex, round: e.round, start: e.start, end: e.end });
      else if (e.breakIndex !== undefined)
        rows.push({
          kind: "break",
          dayIndex: e.dayIndex,
          breakIndex: e.breakIndex,
          breakKind: e.kind as BreakKind,
          label: e.label,
          start: e.start,
          end: e.end,
        });
    }
  }
  return rows;
}

export type MarkLevel = Conflict["level"];

/**
 * Niveau de conflit le plus grave par case (clé « tour|atelier ») et par
 * équipe d'un tour. Les conflits sans tour (atelier jamais visité, repos)
 * restent dans la liste, sans marque sur la grille.
 */
export function conflictMarks(conflicts: Conflict[]) {
  const cells = new Map<string, MarkLevel>();
  const teams = new Map<string, MarkLevel>();
  const raise = (map: Map<string, MarkLevel>, key: string, level: MarkLevel) => {
    if (map.get(key) !== "blocking") map.set(key, level);
  };
  for (const c of conflicts) {
    const rounds = c.rounds ?? (c.round !== undefined ? [c.round] : []);
    for (const round of rounds) {
      if (c.workshopId !== undefined) raise(cells, `${round}|${c.workshopId}`, c.level);
      for (const id of c.teamIds) raise(teams, `${round}|${id}`, c.level);
    }
  }
  return {
    cell: (key: string) => cells.get(key),
    team: (round: number, teamId: string) => teams.get(`${round}|${teamId}`),
  };
}

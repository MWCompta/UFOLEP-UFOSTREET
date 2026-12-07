import type {
  PlannedMatch,
  PlannedTeam,
  ScheduleDraft,
  TeamRef,
} from "./types";

/*
 * Éditions manuelles du planning : fonctions pures, le brouillon d'origine
 * n'est jamais modifié. Elles ne vérifient pas les règles (c'est le rôle de
 * detectConflicts) : seul le cas où l'édition n'a pas de sens (équipe ou
 * atelier introuvable, atelier occupé…) renvoie le brouillon inchangé.
 */

const isRound = (m: PlannedMatch, round: number) =>
  m.phase === "rotation" && m.round === round;

const withMatches = (
  draft: ScheduleDraft,
  matches: PlannedMatch[],
): ScheduleDraft => ({ ...draft, matches });

const renumber = (teams: PlannedTeam[]): PlannedTeam[] =>
  teams.map((t, i) => ({ ...t, position: i + 1 }));

/** Équipe d'un tour : indice de sa rencontre, ou -1 (au repos ou inconnue). */
const matchIndexOf = (draft: ScheduleDraft, round: number, teamId: string) =>
  draft.matches.findIndex(
    (m) => isRound(m, round) && m.teams.some((t) => t.teamId === teamId),
  );

const replaceTeam = (
  m: PlannedMatch,
  from: string,
  to: string,
): PlannedMatch => ({
  ...m,
  teams: m.teams.map((t) => (t.teamId === from ? { ...t, teamId: to } : t)),
});

/** Échange deux équipes d'un même tour (l'une peut être au repos). */
export function swapTeams(
  draft: ScheduleDraft,
  round: number,
  teamA: string,
  teamB: string,
): ScheduleDraft {
  if (teamA === teamB) return draft;
  const ia = matchIndexOf(draft, round, teamA);
  const ib = matchIndexOf(draft, round, teamB);
  if (ia < 0 && ib < 0) return draft;
  const matches = draft.matches.map((m, i) => {
    if (i !== ia && i !== ib) return m;
    // Les deux équipes dans la même rencontre : on échange leurs places.
    if (ia === ib)
      return {
        ...m,
        teams: m.teams.map((t) =>
          t.teamId === teamA
            ? { ...t, teamId: teamB }
            : t.teamId === teamB
              ? { ...t, teamId: teamA }
              : t,
        ),
      };
    return i === ia
      ? replaceTeam(m, teamA, teamB)
      : replaceTeam(m, teamB, teamA);
  });
  return withMatches(draft, matches);
}

/** Déplace la rencontre d'un atelier vers un autre (échange si occupé). */
export function moveMatch(
  draft: ScheduleDraft,
  round: number,
  fromWorkshopId: string,
  toWorkshopId: string,
): ScheduleDraft {
  if (fromWorkshopId === toWorkshopId) return draft;
  const from = draft.matches.findIndex(
    (m) => isRound(m, round) && m.workshopId === fromWorkshopId,
  );
  if (from < 0) return draft;
  const to = draft.matches.findIndex(
    (m) => isRound(m, round) && m.workshopId === toWorkshopId,
  );
  return withMatches(
    draft,
    draft.matches.map((m, i) =>
      i === from
        ? { ...m, workshopId: toWorkshopId }
        : i === to
          ? { ...m, workshopId: fromWorkshopId }
          : m,
    ),
  );
}

/** Met une équipe au repos ; une rencontre qui n'a plus qu'une équipe disparaît. */
export function setRest(
  draft: ScheduleDraft,
  round: number,
  teamId: string,
): ScheduleDraft {
  const index = matchIndexOf(draft, round, teamId);
  if (index < 0) return draft;
  const matches: PlannedMatch[] = [];
  draft.matches.forEach((m, i) => {
    if (i !== index) return void matches.push(m);
    const teams = renumber(m.teams.filter((t) => t.teamId !== teamId));
    if (teams.length >= 2) matches.push({ ...m, teams });
  });
  return withMatches(draft, matches);
}

/**
 * Crée une rencontre avec une équipe au repos sur un atelier libre. Le
 * partenaire est une autre équipe au repos : celle indiquée, sinon la
 * première de la même catégorie. La catégorie vient de `options.categoryId`,
 * sinon de la catégorie courante dans `options.teams`, sinon du brouillon ;
 * `options.teams` permet aussi de trouver un partenaire jamais planifié.
 *
 * Quand l'édition est impossible (équipe qui joue déjà, atelier occupé,
 * catégorie ou partenaire introuvable), la fonction renvoie le MÊME objet
 * `draft` : l'interface compare les références (`result === draft`) pour
 * signaler l'échec, et `applyEdit` n'ajoute alors rien à l'historique.
 */
export function pairWithRest(
  draft: ScheduleDraft,
  round: number,
  teamId: string,
  workshopId: string,
  options: {
    partnerId?: string;
    categoryId?: string;
    teams?: TeamRef[];
  } = {},
): ScheduleDraft {
  if (matchIndexOf(draft, round, teamId) >= 0) return draft;
  if (
    draft.matches.some((m) => isRound(m, round) && m.workshopId === workshopId)
  )
    return draft;

  // Catégories connues : celles du brouillon, remplacées par les courantes.
  const categoryOf = new Map<string, string>();
  for (const m of draft.matches)
    for (const t of m.teams)
      if (!categoryOf.has(t.teamId)) categoryOf.set(t.teamId, m.categoryId);
  for (const t of options.teams ?? []) categoryOf.set(t.id, t.categoryId);
  const categoryId = options.categoryId ?? categoryOf.get(teamId);
  if (categoryId === undefined) return draft;

  const partnerId =
    options.partnerId ??
    [...categoryOf].find(
      ([id, cat]) =>
        id !== teamId &&
        cat === categoryId &&
        matchIndexOf(draft, round, id) < 0,
    )?.[0];
  if (
    partnerId === undefined ||
    partnerId === teamId ||
    matchIndexOf(draft, round, partnerId) >= 0
  )
    return draft;

  return withMatches(draft, [
    ...draft.matches,
    {
      phase: "rotation",
      round,
      workshopId,
      categoryId,
      teams: [
        { teamId, position: 1 },
        { teamId: partnerId, position: 2 },
      ],
    },
  ]);
}

export type History = {
  past: ScheduleDraft[];
  present: ScheduleDraft;
  future: ScheduleDraft[];
};

export const createHistory = (draft: ScheduleDraft): History => ({
  past: [],
  present: draft,
  future: [],
});

/** Applique une édition ; sans effet (même brouillon) elle n'entre pas dans l'historique. */
export function applyEdit(
  history: History,
  edit: (draft: ScheduleDraft) => ScheduleDraft,
): History {
  const next = edit(history.present);
  if (next === history.present) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: [],
  };
}

export function undo(history: History): History {
  if (history.past.length === 0) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

export function redo(history: History): History {
  if (history.future.length === 0) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}

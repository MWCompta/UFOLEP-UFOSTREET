import { teamStatusLabel } from "../tournament/team-status";
import { findGroup, type PlayGroup } from "./groups";
import { evaluateRotation } from "./quality";
import {
  groupsOf,
  TRIO_RULE_EXCLUDED,
  type RotationRound,
} from "./rotation-utils";
import type {
  PlannedMatch,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "./types";

export type Conflict = {
  level: "blocking" | "warning";
  code:
    | "TEAM_TWICE_IN_ROUND"
    | "WORKSHOP_TWICE_IN_ROUND"
    | "CATEGORY_MIX"
    | "CATEGORY_UNKNOWN"
    | "GROUP_SPLIT_DAY"
    | "TRIO_NOT_ALLOWED"
    | "REPEATED_OPPONENT"
    | "UNVISITED_WORKSHOP"
    | "REST_IMBALANCE"
    | "TEAM_NOT_ELIGIBLE"
    | "TEAM_MISSING"
    | "TEAM_CATEGORY_CHANGED"
    | "WORKSHOP_INVALID"
    | "ROUND_OUT_OF_RANGE"
    | "MATCH_SIZE_INVALID"
    | "BREAK_INVALID";
  /** Tour où le conflit est montré (cible de « Voir dans la grille »). */
  round?: number;
  /** Tous les tours à marquer dans la grille, s'il y en a plusieurs (sinon `round`). */
  rounds?: number[];
  workshopId?: string;
  teamIds: string[];
  message: string;
};

type Context = {
  teams: TeamRef[];
  workshops: WorkshopRef[];
  /**
   * Équipes déjà au planning enregistré : sans elles, une équipe forfait ne
   * peut pas être ajoutée (save_schedule). Absent : toute équipe forfait passe.
   */
  previouslyScheduledTeamIds?: string[];
  /**
   * Catégories du tournoi : une catégorie absente de cette liste (supprimée
   * depuis) est un conflit bloquant. Absent : pas de contrôle.
   */
  categories?: { id: string }[];
  /**
   * Groupes de rencontre fusionnés (une catégorie absente forme un groupe
   * seul) : une journée doit contenir toutes leurs catégories ou aucune.
   */
  groups?: PlayGroup[];
};

/** Statuts planifiables ; « forfait » reste au planning s'il y était déjà. */
const SCHEDULABLE = new Set(["confirmed", "present"]);
const KEPT_IF_SCHEDULED = "forfeit";

const teamLabel = (t: TeamRef | undefined, id: string) =>
  t ? (t.number !== null ? `${t.name} (n° ${t.number})` : t.name) : id;

/** Tours globaux du brouillon, avec les catégories de la journée de chacun. */
export function roundsOf(draft: ScheduleDraft): RotationRound[] {
  const rounds: RotationRound[] = [];
  let next = 1;
  for (const day of draft.days) {
    for (let i = 0; i < day.roundCount; i++) {
      rounds.push({
        round: next++,
        categoryIds: day.categoryIds,
        // Une journée complète chaque jour : les visites repartent à zéro.
        resetVisits:
          i === 0 &&
          day.dayIndex !== draft.days[0].dayIndex &&
          draft.settings.scenario === "full_each_day",
      });
    }
  }
  return rounds;
}

/** Journée (par dayIndex) d'une rencontre, ou undefined si inconnue. */
function dayOf(draft: ScheduleDraft, m: PlannedMatch) {
  if (m.phase === "rupture") {
    const brk =
      m.breakIndex !== undefined ? draft.breaks[m.breakIndex] : undefined;
    return brk && draft.days.find((d) => d.dayIndex === brk.dayIndex);
  }
  if (m.round === undefined) return undefined;
  let upTo = 0;
  for (const day of draft.days) {
    upTo += day.roundCount;
    if (m.round <= upTo) return day;
  }
  return undefined;
}

/**
 * Conflits d'un brouillon. Les conflits bloquants reprennent les contrôles de
 * `save_schedule` portant sur les équipes, les catégories et les ateliers
 * d'un tour ; les avertissements viennent de la qualité de la rotation.
 */
export function detectConflicts(
  draft: ScheduleDraft,
  ctx: Context,
): Conflict[] {
  const conflicts: Conflict[] = [];
  const teamById = new Map(ctx.teams.map((t) => [t.id, t]));
  const workshopById = new Map(ctx.workshops.map((w) => [w.id, w]));
  const wLabel = (id: string) => workshopById.get(id)?.label ?? id;
  const tLabel = (id: string) => teamLabel(teamById.get(id), id);

  const totalRounds = draft.days.reduce((n, d) => n + d.roundCount, 0);
  const groups = ctx.groups ?? [];
  const knownCategories = ctx.categories
    ? new Set(ctx.categories.map((c) => c.id))
    : null;
  const unknownCategory = (id: string) =>
    knownCategories !== null && !knownCategories.has(id);
  // Groupe inconnu : ni groupe fusionné, ni groupe seul d'une catégorie existante.
  const unknownGroup = (id: string) =>
    !groups.some((g) => g.id === id) && unknownCategory(id);
  /** Catégories de chaque groupe : sa composition, et celles de ses équipes. */
  const groupCategories = new Map<string, Set<string>>();
  for (const t of ctx.teams) {
    const set = groupCategories.get(t.groupId) ?? new Set(findGroup(groups, t.groupId).categoryIds);
    set.add(t.categoryId);
    groupCategories.set(t.groupId, set);
  }
  const categoriesOfGroup = (id: string) =>
    groupCategories.get(id) ?? new Set(findGroup(groups, id).categoryIds);

  // Journées : catégories qui n'existent plus (supprimées depuis la génération).
  for (const day of draft.days)
    if (day.categoryIds?.some(unknownCategory))
      conflicts.push({
        level: "blocking",
        code: "CATEGORY_UNKNOWN",
        teamIds: [],
        message: `Jour ${day.dayIndex} : une catégorie de la journée n'existe plus. Modifiez les réponses de l'assistant puis régénérez.`,
      });

  // Journées : un groupe fusionné joue entier ou pas du tout.
  for (const day of draft.days) {
    if (!day.categoryIds) continue;
    const listed = new Set(day.categoryIds);
    if (
      groups.some(
        (g) =>
          g.categoryIds.some((c) => listed.has(c)) &&
          !g.categoryIds.every((c) => listed.has(c)),
      )
    )
      conflicts.push({
        level: "blocking",
        code: "GROUP_SPLIT_DAY",
        teamIds: [],
        message: `Jour ${day.dayIndex} : les catégories d'un même groupe doivent jouer les mêmes jours.`,
      });
  }

  // Blocs : tour d'insertion dans la plage et dans la journée du bloc.
  draft.breaks.forEach((b, index) => {
    const day = draft.days.find((d) => d.dayIndex === b.dayIndex);
    const label = b.label || `n° ${index + 1}`;
    if (!day) {
      conflicts.push({
        level: "blocking",
        code: "BREAK_INVALID",
        teamIds: [],
        message: `Bloc « ${label} » : il appartient à une journée qui n'existe pas.`,
      });
      return;
    }
    const before = draft.days
      .filter((d) => d.dayIndex < day.dayIndex)
      .reduce((n, d) => n + d.roundCount, 0);
    const upTo = before + day.roundCount;
    if (b.afterRound < before || b.afterRound > upTo)
      conflicts.push({
        level: "blocking",
        code: "ROUND_OUT_OF_RANGE",
        teamIds: [],
        message: `Bloc « ${label} » : il est placé après le tour ${b.afterRound}, hors de sa journée (tours ${before} à ${upTo}).`,
      });
  });

  const teamPlace = new Map<string, number>(); // clé tour/bloc + équipe
  const workshopPlace = new Map<string, number>();
  const notEligible = new Set<string>();
  const reportedTwice = new Set<string>();
  const scheduled = new Set<string>();

  draft.matches.forEach((m, index) => {
    const isRotation = m.phase === "rotation";
    const slot = isRotation ? `r${m.round}` : `b${m.breakIndex ?? `m${index}`}`;
    const where = isRotation
      ? `Tour ${m.round}`
      : `Rupture « ${draft.breaks[m.breakIndex ?? -1]?.label ?? "?"} »`;
    const round = isRotation ? m.round : undefined;
    const ids = m.teams.map((t) => t.teamId);
    const ws = workshopById.get(m.workshopId);
    const push = (
      code: Conflict["code"],
      message: string,
      teamIds: string[] = [],
    ) =>
      conflicts.push({
        level: "blocking",
        code,
        round,
        workshopId: m.workshopId,
        teamIds,
        message: `${where} : ${message}`,
      });

    // Structure : mêmes contrôles que save_schedule.
    if (ids.length < 1 || ids.length > 64)
      push(
        "MATCH_SIZE_INVALID",
        `rencontre à ${ids.length} équipe(s) sur ${wLabel(m.workshopId)} (de 1 à 64 attendues).`,
        ids,
      );
    if (isRotation) {
      if (!ws)
        push("WORKSHOP_INVALID", `l'atelier ${m.workshopId} est inconnu.`);
      else if (!ws.inRotation)
        push(
          "WORKSHOP_INVALID",
          `l'atelier ${ws.label} n'est pas en rotation.`,
        );
      if (m.round === undefined || m.round < 1 || m.round > totalRounds)
        push(
          "ROUND_OUT_OF_RANGE",
          `ce tour n'existe pas (les tours vont de 1 à ${totalRounds}).`,
        );
      if (ids.length >= 1 && (ids.length < 2 || ids.length > 3))
        push(
          "MATCH_SIZE_INVALID",
          `une rencontre en rotation compte 2 ou 3 équipes (${ids.length} sur ${wLabel(m.workshopId)}).`,
          ids,
        );
    } else {
      const brk =
        m.breakIndex !== undefined ? draft.breaks[m.breakIndex] : undefined;
      if (!brk || brk.kind !== "rupture")
        push(
          "BREAK_INVALID",
          `la rencontre sur ${wLabel(m.workshopId)} n'est rattachée à aucun bloc de rupture.`,
        );
      if (!ws || !ws.isRupture || (brk && brk.workshopId !== m.workshopId))
        push(
          "WORKSHOP_INVALID",
          `l'atelier ${wLabel(m.workshopId)} ne correspond pas à celui du bloc de rupture.`,
        );
    }

    if (isRotation) {
      const key = `${slot}|${m.workshopId}`;
      workshopPlace.set(key, (workshopPlace.get(key) ?? 0) + 1);
      if (workshopPlace.get(key) === 2)
        conflicts.push({
          level: "blocking",
          code: "WORKSHOP_TWICE_IN_ROUND",
          round,
          workshopId: m.workshopId,
          teamIds: [],
          message: `${where} : l'atelier ${wLabel(m.workshopId)} accueille plusieurs rencontres.`,
        });
      if (
        ids.length === 3 &&
        workshopById.get(m.workshopId)?.ruleType === TRIO_RULE_EXCLUDED
      )
        conflicts.push({
          level: "blocking",
          code: "TRIO_NOT_ALLOWED",
          round,
          workshopId: m.workshopId,
          teamIds: ids,
          message: `${where} : une rencontre à trois n'est pas possible sur ${wLabel(m.workshopId)} (duel uniquement).`,
        });
    }

    for (const id of new Set(ids)) {
      scheduled.add(id);
      const key = `${slot}|${id}`;
      const count = ids.filter((x) => x === id).length;
      teamPlace.set(key, (teamPlace.get(key) ?? 0) + count);
      if (teamPlace.get(key)! > 1 && !reportedTwice.has(key)) {
        reportedTwice.add(key);
        conflicts.push({
          level: "blocking",
          code: "TEAM_TWICE_IN_ROUND",
          round,
          workshopId: m.workshopId,
          teamIds: [id],
          message: `${where} : ${tLabel(id)} joue plusieurs rencontres.`,
        });
      }
    }

    // Équipes inconnues ou non planifiables.
    for (const id of new Set(ids)) {
      const t = teamById.get(id);
      if (
        t &&
        (SCHEDULABLE.has(t.status) ||
          (t.status === KEPT_IF_SCHEDULED &&
            (!ctx.previouslyScheduledTeamIds ||
              ctx.previouslyScheduledTeamIds.includes(id))))
      )
        continue;
      if (notEligible.has(id)) continue;
      notEligible.add(id);
      conflicts.push({
        level: "blocking",
        code: "TEAM_NOT_ELIGIBLE",
        round,
        workshopId: m.workshopId,
        teamIds: [id],
        message: t
          ? `${tLabel(id)} ne peut pas être planifiée (statut « ${teamStatusLabel(t.status)} »).`
          : `Équipe inconnue au planning (${id}).`,
      });
    }

    if (unknownGroup(m.groupId))
      push(
        "CATEGORY_UNKNOWN",
        `la catégorie de la rencontre sur ${wLabel(m.workshopId)} n'existe plus. Régénérez le planning.`,
        ids,
      );

    // Groupes : mélange entre équipes, ou équipe dont la catégorie (donc le
    // groupe) a changé.
    const known = [...new Set(ids)]
      .map((id) => teamById.get(id))
      .filter((t): t is TeamRef => t !== undefined);
    const teamGroups = new Set(known.map((t) => t.groupId));
    if (teamGroups.size > 1)
      conflicts.push({
        level: "blocking",
        code: "CATEGORY_MIX",
        round,
        workshopId: m.workshopId,
        teamIds: ids,
        message: `${where} : la rencontre sur ${wLabel(m.workshopId)} mélange des équipes de catégories différentes.`,
      });
    else
      for (const t of known)
        if (t.groupId !== m.groupId)
          conflicts.push({
            level: "blocking",
            code: "TEAM_CATEGORY_CHANGED",
            round,
            workshopId: m.workshopId,
            teamIds: [t.id],
            message: `${where} : la catégorie de ${tLabel(t.id)} ne correspond pas à celle de la rencontre. Régénérez le planning ou déplacez l'équipe.`,
          });

    // Groupe absent de la journée de la rencontre.
    const day = dayOf(draft, m);
    if (
      day?.categoryIds &&
      !day.categoryIds.includes(m.groupId) &&
      ![...categoriesOfGroup(m.groupId)].some((c) => day.categoryIds!.includes(c))
    )
      conflicts.push({
        level: "blocking",
        code: "CATEGORY_MIX",
        round,
        workshopId: m.workshopId,
        teamIds: ids,
        message: `${where} : la catégorie de la rencontre sur ${wLabel(m.workshopId)} ne joue pas ce jour-là.`,
      });
  });

  // Avertissements : qualité de la rotation (équipes planifiables seulement).
  const eligible = ctx.teams.filter(
    (t) =>
      SCHEDULABLE.has(t.status) ||
      (t.status === KEPT_IF_SCHEDULED && scheduled.has(t.id)),
  );
  const rounds = roundsOf(draft);
  const rotation = draft.matches.filter((m) => m.phase === "rotation");

  const pairs = new Map<string, number[]>();
  for (const m of rotation) {
    if (m.round === undefined) continue;
    const ids = m.teams.map((t) => t.teamId);
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const [a, b] = ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]];
        pairs.set(`${a}|${b}`, [...(pairs.get(`${a}|${b}`) ?? []), m.round]);
      }
  }
  for (const [key, list] of pairs)
    if (list.length > 1) {
      const teamIds = key.split("|");
      const rounds = [...new Set(list)].sort((x, y) => x - y);
      conflicts.push({
        level: "warning",
        code: "REPEATED_OPPONENT",
        // Montré à la seconde rencontre ; chaque rencontre est marquée dans la grille.
        round: rounds[1] ?? rounds[0],
        rounds,
        teamIds,
        message: `${tLabel(teamIds[0])} et ${tLabel(teamIds[1])} se rencontrent ${list.length} fois (tours ${rounds.join(", ")}).`,
      });
    }

  if (rounds.length > 0) {
    const quality = evaluateRotation(rotation, {
      rounds,
      teams: eligible,
      workshops: ctx.workshops,
    });
    for (const u of quality.unvisited)
      conflicts.push({
        level: "warning",
        code: "UNVISITED_WORKSHOP",
        workshopId: u.workshopId,
        teamIds: [u.teamId],
        message: `${tLabel(u.teamId)} ne passe jamais sur ${wLabel(u.workshopId)}.`,
      });
    for (const groupId of groupsOf(eligible)) {
      const teams = eligible.filter((t) => t.groupId === groupId);
      const q = evaluateRotation(
        rotation.filter((m) => m.groupId === groupId),
        { rounds, teams, workshops: ctx.workshops },
      );
      if (q.restsMax - q.restsMin > 1)
        conflicts.push({
          level: "warning",
          code: "REST_IMBALANCE",
          teamIds: teams.map((t) => t.id),
          message: `Repos mal répartis dans cette catégorie : de ${q.restsMin} à ${q.restsMax} tours selon les équipes.`,
        });
    }
  }

  // Équipes confirmées ou présentes absentes du planning (groupes jouables).
  const sizes = new Map<string, number>();
  for (const t of eligible)
    sizes.set(t.groupId, (sizes.get(t.groupId) ?? 0) + 1);
  for (const t of eligible)
    if (
      SCHEDULABLE.has(t.status) &&
      !scheduled.has(t.id) &&
      (sizes.get(t.groupId) ?? 0) >= 2
    )
      conflicts.push({
        level: "warning",
        code: "TEAM_MISSING",
        teamIds: [t.id],
        message: `${tLabel(t.id)} n'est dans aucune rencontre du planning.`,
      });

  return conflicts;
}

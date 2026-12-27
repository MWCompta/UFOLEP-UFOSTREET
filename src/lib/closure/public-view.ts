/**
 * Vue de la page de résultats publique (spec module 6a § 5.1) : podiums, classement final, tous les
 * scores et qualifiées confirmées, tirés des résultats de clôture. Fonction pure ; chaque champ est
 * recopié explicitement (nom et numéro d'équipe, places, points, scores) : aucune donnée de joueur·se
 * ne peut passer sur la page publique.
 */
import { placeLabel } from "@/lib/finals/views";
import type { CategoryTag } from "@/lib/schedule/views";
import type { Closure, ClosureMatch, ClosureUnit } from "./results";

export type PublicCategory = { id: string; label: string };

export type PublicPodium = {
  unitId: string;
  label: string;
  incomplete: boolean;
  /** Vide pour une unité sans aucun résultat. */
  rows: {
    place: number;
    /** « 1er », « 3e ex æquo »… */
    placeLabel: string;
    name: string;
    number: number | null;
    /** Points préliminaires ; null pour une place de la phase finale. */
    points: number | null;
    /** Badge de catégorie dans un groupe fusionné. */
    category: CategoryTag | null;
  }[];
};

export type PublicFinalTable = {
  unitId: string;
  label: string;
  incomplete: boolean;
  /** Places de la phase finale terminée ; sinon rangs du classement préliminaire. */
  final: boolean;
  rows: {
    teamId: string;
    place: string;
    name: string;
    number: number | null;
    points: number;
    bonus: number;
    played: number;
    wins: number;
    draws: number;
    losses: number;
    goalDiff: number;
    forfeit: boolean;
    category: CategoryTag | null;
  }[];
};

export type PublicMatch = {
  /** Nom de la rencontre finale (« Finale ») ; null en préliminaire. */
  label: string | null;
  workshop: string | null;
  /** Groupe de rencontre, seulement s'il y en a plusieurs dans la section. */
  group: string | null;
  teams: { name: string; score: number | null; forfeit: boolean; winner: boolean }[];
  /** Manière dont une rencontre finale a été décidée, hors score. */
  note: string | null;
};

export type PublicScoreSection = { title: string; matches: PublicMatch[] };

export type PublicQualified = { categoryId: string; categoryLabel: string; teamName: string };

export type PublicResultsView = {
  podiums: PublicPodium[];
  tabs: { final: PublicFinalTable[]; scores: PublicScoreSection[] };
  qualified: PublicQualified[];
  incompleteIds: string[];
};

const NOTES: Record<NonNullable<ClosureMatch["decidedBy"]>, string | null> = {
  score: null,
  prelim: "Décidée au classement préliminaire",
  table: "Décidée par la table de marque",
  forfeit: "Décidée par forfait",
};

export function publicResultsView(
  closure: Closure,
  qualified: { categoryId: string; teamName: string }[],
  categories: PublicCategory[],
): PublicResultsView {
  const tags = new Map(categories.map((c, colorIndex) => [c.id, { label: c.label, colorIndex }]));
  // Badge seulement dans une unité qui mêle plusieurs catégories (groupe fusionné jusqu'à la fin).
  const tag = (u: ClosureUnit, categoryId: string): CategoryTag | null =>
    u.categoryIds.length > 1 ? (tags.get(categoryId) ?? null) : null;

  const podiums = closure.units.map(
    (u): PublicPodium => ({
      unitId: u.id,
      label: u.label,
      incomplete: !u.complete,
      rows: u.podium.map((r) => ({
        place: r.place,
        placeLabel: r.label,
        name: r.name,
        number: r.number,
        points: r.points,
        category: tag(u, r.categoryId),
      })),
    }),
  );

  const final = closure.units.map((u): PublicFinalTable => {
    const isFinal = u.finalRows.some((r) => r.finalPlace !== undefined);
    return {
      unitId: u.id,
      label: u.label,
      incomplete: !u.complete,
      final: isFinal,
      rows: u.finalRows.map((r) => ({
        teamId: r.teamId,
        place:
          isFinal && r.finalPlace !== undefined ? placeLabel(r.finalPlace, r.tied ?? false) : String(r.rank),
        name: r.name,
        number: r.number,
        points: r.points,
        bonus: r.bonus,
        played: r.played,
        wins: r.wins,
        draws: r.draws,
        losses: r.losses,
        goalDiff: r.goalDiff,
        forfeit: r.forfeit,
        category: tag(u, r.categoryId),
      })),
    };
  });

  const order = new Map(categories.map((c, i) => [c.id, i]));
  const shownQualified = qualified
    .filter((q) => order.has(q.categoryId))
    .sort((a, b) => order.get(a.categoryId)! - order.get(b.categoryId)!)
    .map((q) => ({ categoryId: q.categoryId, categoryLabel: tags.get(q.categoryId)!.label, teamName: q.teamName }));

  return {
    podiums,
    tabs: { final, scores: scoreSections(closure.matches) },
    qualified: shownQualified,
    incompleteIds: closure.units.filter((u) => !u.complete).map((u) => u.id),
  };
}

/**
 * Sections de « Tous les scores », dans l'ordre des rencontres de clôture : un tour (ou une rupture)
 * à la suite, puis la phase finale de chaque unité.
 */
function scoreSections(matches: ClosureMatch[]): PublicScoreSection[] {
  const prelim = matches.filter((m) => m.phase === "preliminary");
  const finals = matches.filter((m) => m.phase === "final");
  const finalUnits = new Set(finals.map((m) => m.group));
  const severalGroups = new Set(prelim.map((m) => m.group)).size > 1;

  const sections: PublicScoreSection[] = [];
  const push = (title: string, m: ClosureMatch, group: string | null) => {
    const last = sections.at(-1);
    const shown = toPublicMatch(m, group);
    if (last && last.title === title) last.matches.push(shown);
    else sections.push({ title, matches: [shown] });
  };
  for (const m of prelim) {
    const title = m.round !== null ? `Tour ${m.round}` : (m.label ?? "Autres rencontres");
    push(title, m, severalGroups ? m.group : null);
  }
  for (const m of finals) {
    push(finalUnits.size > 1 ? `Phase finale — ${m.group}` : "Phase finale", m, null);
  }
  return sections;
}

function toPublicMatch(m: ClosureMatch, group: string | null): PublicMatch {
  return {
    label: m.phase === "final" ? m.label : null,
    workshop: m.workshop,
    group,
    teams: m.teams.map((t, i) => ({ name: t.name, score: t.score, forfeit: t.forfeit, winner: m.winner === i })),
    note: m.decidedBy ? NOTES[m.decidedBy] : null,
  };
}

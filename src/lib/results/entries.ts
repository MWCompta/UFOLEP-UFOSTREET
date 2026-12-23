/**
 * Rencontres de l'écran de saisie et de la table de marque : instantané publié
 * relié aux rencontres en base. Pur (aucun accès à la base) : la table de marque
 * le recalcule dans le navigateur à chaque rafraîchissement.
 */
import { currentRound, editDeadline } from "@/domain/ranking/deadlines";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import type { CoachCard } from "@/domain/scoring/match-points";
import type { ScoringRule } from "@/domain/scoring/rules";
import type { CurrentResult } from "./save";
import type { StaffResults } from "./schemas";

/** Ce que `buildEntryMatches` lit du contexte de saisie. */
export type EntryContext = { staff: StaffResults; rules: Map<string, ScoringRule | null> };

export type EntryTeam = { teamId: string; label: string; cardsLeft: CoachCard[] };

/** Rencontre prête pour l'écran de saisie (créneau, barème, équipes, résultat actuel). */
export type EntryMatch = {
  matchId: string;
  phase: "rotation" | "rupture";
  round: number | null;
  breakIndex: number | null;
  /** « Tour 3 » ou libellé du bloc. */
  slotLabel: string;
  start: string | null;
  end: string | null;
  /** Heure limite de saisie / correction libre (ISO), null si introuvable. */
  deadline: string | null;
  workshopId: string;
  workshopLabel: string;
  locationLabel: string;
  /** Nom du groupe de la rencontre (libellé de la catégorie pour un groupe seul). */
  categoryLabel: string;
  rule: ScoringRule | null;
  teams: EntryTeam[];
  current: CurrentResult | null;
  /** Équipes déclarées forfait d'avance (forfait de journée) : pré-cochées. */
  forfeitTeamIds: string[];
};

const teamLabel = (t: { number: number | null; name: string }) =>
  t.number !== null ? `n° ${t.number} ${t.name}` : t.name;

/** Relie les rencontres en base (identifiants) à l'instantané publié (horaires, libellés). */
export function buildEntryMatches(snapshot: PublishedSnapshot, ctx: EntryContext): EntryMatch[] {
  const teams = new Map(snapshot.teams.map((t) => [t.teamId, t]));
  const workshops = new Map(snapshot.workshops.map((w) => [w.id, w]));
  // Nom du groupe de la rencontre : celui de l'instantané, ou le libellé de la catégorie d'un groupe seul.
  const groupLabels = new Map([
    ...snapshot.matches.map((m) => [m.groupId, m.groupLabel] as const),
    ...snapshot.categories.map((c) => [c.id, c.label] as const),
  ]);
  const results = new Map(ctx.staff.results.map((r) => [r.matchId, r]));
  const forfeits = new Map<string, string[]>();
  for (const f of ctx.staff.forfeits) forfeits.set(f.matchId, [...(forfeits.get(f.matchId) ?? []), f.teamId]);

  return ctx.staff.matches.map((m) => {
    const slot = snapshot.timeline.find((e) =>
      m.phase === "rotation"
        ? e.kind === "round" && e.round === m.round
        : e.kind !== "round" && e.breakIndex === m.breakIndex,
    );
    let deadline: string | null = null;
    if (slot) {
      try {
        deadline = editDeadline(snapshot, {
          phase: m.phase,
          round: m.round,
          breakIndex: m.breakIndex,
          dayIndex: slot.dayIndex,
        });
      } catch {
        deadline = null;
      }
    }
    const w = workshops.get(m.workshopId);
    const r = results.get(m.matchId);
    return {
      matchId: m.matchId,
      phase: m.phase,
      round: m.round,
      breakIndex: m.breakIndex,
      slotLabel: m.phase === "rotation" ? `Tour ${m.round}` : (slot?.label ?? "Rupture"),
      start: slot?.start ?? null,
      end: slot?.end ?? null,
      deadline,
      workshopId: m.workshopId,
      workshopLabel: w?.label ?? "Atelier",
      locationLabel: w?.locationLabel ?? "",
      categoryLabel: groupLabels.get(m.groupId) ?? "",
      rule: ctx.rules.get(m.workshopId) ?? null,
      teams: m.teamIds.map((id) => {
        const t = teams.get(id);
        return { teamId: id, label: t ? teamLabel(t) : "Équipe", cardsLeft: ctx.staff.cardsLeft[id] ?? [] };
      }),
      current: r ? { version: r.version, enteredBy: r.enteredBy, updatedAt: r.updatedAt, teams: r.teams } : null,
      forfeitTeamIds: forfeits.get(m.matchId) ?? [],
    };
  });
}

/**
 * Ordre de l'écran : rencontres du tour en cours (`currentRound`) et des blocs
 * en cours en tête ; puis les précédentes (plus récente d'abord) et celles à venir.
 */
export function arrangeMatches(
  matches: EntryMatch[],
  snapshot: PublishedSnapshot,
  now: Date,
): { current: EntryMatch[]; previous: EntryMatch[]; upcoming: EntryMatch[] } {
  const cur = currentRound(snapshot, now);
  const t = now.getTime();
  const startOf = (m: EntryMatch) => (m.start ? Date.parse(m.start) : Number.POSITIVE_INFINITY);
  const isCurrent = (m: EntryMatch) =>
    m.phase === "rotation"
      ? cur !== null && m.round === cur.round
      : m.start !== null && m.end !== null && Date.parse(m.start) <= t && t < Date.parse(m.end);
  const byStart = (a: EntryMatch, b: EntryMatch) => startOf(a) - startOf(b) || (a.round ?? 0) - (b.round ?? 0);
  const current = matches.filter(isCurrent).sort(byStart);
  const rest = matches.filter((m) => !isCurrent(m));
  return {
    current,
    previous: rest.filter((m) => startOf(m) <= t).sort((a, b) => byStart(b, a)),
    upcoming: rest.filter((m) => startOf(m) > t).sort(byStart),
  };
}

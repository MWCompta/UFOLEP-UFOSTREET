/**
 * Instantané réduit au classement (`StandingsSnapshot`) : la page publique le
 * projette depuis l'instantané déjà contrôlé par `loadPublicSchedule` et n'envoie
 * que lui au navigateur (pas de libellés d'ateliers ni d'horaires de rencontres).
 * Simple projection : ni nouveau contrôle de forme, ni calcul. Les tours gardent
 * leur début prévu (pris du déroulé) pour que le retard décale aussi leur fin.
 */
import { shiftSnapshot, type DayDelay } from "@/domain/live/shift";
import type { StandingsSnapshot } from "@/domain/ranking/standings";
import type { PublishedSchedule } from "@/lib/schedule/published";

export function standingsSnapshot(snapshot: PublishedSchedule["snapshot"]): StandingsSnapshot {
  const roundStart = new Map(
    snapshot.timeline.filter((e) => e.kind === "round" && e.round !== null).map((e) => [e.round, e.start]),
  );
  return {
    days: snapshot.days.map((d) => ({ dayIndex: d.dayIndex, categoryIds: d.categoryIds })),
    rounds: (snapshot.rounds ?? []).map((r) => {
      const start = roundStart.get(r.round);
      return { round: r.round, dayIndex: r.dayIndex, ...(start !== undefined && { start }), end: r.end };
    }),
    matches: snapshot.matches
      .filter((m) => m.phase === "rotation")
      .map((m) => ({
        phase: m.phase,
        round: m.round,
        categoryId: m.categoryId,
        teams: m.teams.map((t) => ({ teamId: t.teamId })),
      })),
    teams: snapshot.teams.map((t) => ({
      teamId: t.teamId,
      number: t.number,
      name: t.name,
      categoryId: t.categoryId,
      ...(t.fromRound !== undefined && { fromRound: t.fromRound }),
      ...(t.absentRounds !== undefined && { absentRounds: t.absentRounds }),
    })),
    categories: snapshot.categories.map((c) => ({ id: c.id, label: c.label, groupId: c.groupId })),
  };
}

/**
 * Instantané du classement décalé du retard de chaque jour (`shiftSnapshot`) : seules
 * les fins de tours (points de repos) dépendent de l'heure.
 */
export function shiftStandingsSnapshot(snapshot: StandingsSnapshot, delays: DayDelay[]): StandingsSnapshot {
  if (delays.length === 0) return snapshot;
  return { ...snapshot, rounds: shiftSnapshot({ rounds: snapshot.rounds, matches: [] }, delays).rounds ?? [] };
}

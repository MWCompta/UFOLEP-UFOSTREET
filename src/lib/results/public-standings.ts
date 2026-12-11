/**
 * Instantané réduit au classement (`StandingsSnapshot`) : la page publique le
 * projette depuis l'instantané déjà contrôlé par `loadPublicSchedule` et n'envoie
 * que lui au navigateur (pas de libellés d'ateliers ni d'horaires de rencontres).
 * Simple projection : ni nouveau contrôle de forme, ni calcul.
 */
import type { StandingsSnapshot } from "@/domain/ranking/standings";
import type { PublishedSchedule } from "@/lib/schedule/published";

export function standingsSnapshot(snapshot: PublishedSchedule["snapshot"]): StandingsSnapshot {
  return {
    days: snapshot.days.map((d) => ({ dayIndex: d.dayIndex, categoryIds: d.categoryIds })),
    rounds: (snapshot.rounds ?? []).map((r) => ({ round: r.round, dayIndex: r.dayIndex, end: r.end })),
    matches: snapshot.matches
      .filter((m) => m.phase === "rotation")
      .map((m) => ({
        phase: m.phase,
        round: m.round,
        categoryId: m.categoryId,
        teams: m.teams.map((t) => ({ teamId: t.teamId })),
      })),
    teams: snapshot.teams.map((t) => ({ teamId: t.teamId, number: t.number, name: t.name, categoryId: t.categoryId })),
    categories: snapshot.categories.map((c) => ({ id: c.id, label: c.label })),
  };
}

import { describe, expect, it, vi } from "vitest";
import type { PublicParticipation } from "@/lib/stats/schemas";
import type { GroupHighlights, SportStats, TeamSport } from "@/lib/stats/sport";
import { publicStatsResult, publicStatsView } from "@/lib/stats/public-view";

const categories = [
  { id: "u13", label: "U13" },
  { id: "fem", label: "Féminine" },
  { id: "mixte", label: "Mixte" },
];

const team = (name: string, groupId: string, rank: number, extra: Partial<TeamSport> = {}): TeamSport => ({
  teamId: `t-${name}`,
  name,
  categoryId: groupId,
  groupId,
  rank,
  points: 10 - rank,
  wins: 2,
  draws: 0,
  losses: 1,
  goalsFor: 5,
  goalsAgainst: 3,
  biggestWin: 2,
  longestWinStreak: 2,
  ruptures: 1,
  story: 0,
  finalsPath: null,
  familyPoints: [{ familyId: "f1", label: "Ballon", points: 6 }],
  radar: [{ familyId: "f1", label: "Ballon", value: rank === 1 ? 1 : null }],
  ...extra,
});

const highlight = (groupId: string, label: string, extra: Partial<GroupHighlights> = {}): GroupHighlights => ({
  groupId,
  label,
  bestAttack: null,
  bestDefense: null,
  biggestWin: null,
  ...extra,
});

const stats = (): SportStats => ({
  // Ordre de la clôture (unités), volontairement mêlé.
  teams: [
    team("Delta", "mixte", 2),
    team("Alpha", "u13", 2),
    team("Bravo", "u13", 1),
    team("Charlie", "mixte", 1),
    team("Echo", "u13", 3),
  ],
  rankEvolution: [
    {
      groupId: "u13",
      label: "U13",
      steps: [
        {
          round: 1,
          ranks: [
            { teamId: "t-Alpha", rank: 1 },
            { teamId: "t-Bravo", rank: 2 },
          ],
        },
        {
          round: 2,
          ranks: [
            { teamId: "t-Bravo", rank: 1 },
            { teamId: "t-Alpha", rank: 2 },
            { teamId: "t-Echo", rank: 3 },
          ],
        },
      ],
    },
    { groupId: "mixte", label: "Mixte", steps: [] },
  ],
  workshops: [
    {
      workshopId: "w1",
      label: "Foot",
      familyLabel: "Ballon",
      played: 4,
      averageScore: 2.5,
      drawShare: 0.25,
      successRate: null,
      averageGap: 1,
    },
    {
      workshopId: "w2",
      label: "Relais",
      familyLabel: "Course",
      played: 0,
      averageScore: null,
      drawShare: null,
      successRate: null,
      averageGap: null,
    },
  ],
  closestWorkshopId: "w1",
  highlights: [
    highlight("u13", "U13", {
      bestAttack: { teamId: "t-Bravo", goalsFor: 9 },
      bestDefense: { teamId: "t-Alpha", goalsAgainst: 1 },
      biggestWin: { teamIds: ["t-Bravo", "t-Echo"], gap: 4, workshop: "Foot" },
    }),
    highlight("mixte", "Mixte"),
  ],
});

const participation: NonNullable<PublicParticipation> = {
  teams: 4,
  players: 12,
  byCategory: [
    { categoryId: "mixte", label: "Mixte", teams: 1, players: 4 },
    { categoryId: "u13", label: "U13", teams: 3, players: 8 },
  ],
  averageAge: 12.5,
  girls: 5,
  boys: 7,
  cities: 3,
};

describe("publicStatsView", () => {
  it("masque la participation quand elle est absente (moins de 10 participant·es)", () => {
    expect(publicStatsView(stats(), null, categories).participation).toBeNull();
  });

  it("trie le sélecteur d'équipe par groupe (ordre des groupes) puis par rang", () => {
    const view = publicStatsView(stats(), null, categories);
    expect(view.teams.map((t) => t.name)).toEqual(["Bravo", "Alpha", "Echo", "Charlie", "Delta"]);
    expect(view.teams.map((t) => t.groupLabel)).toEqual(["U13", "U13", "U13", "Mixte", "Mixte"]);
  });

  it("limite la comparaison du radar aux autres équipes du même groupe", () => {
    const view = publicStatsView(stats(), null, categories);
    expect(view.compareWith["t-Alpha"]).toEqual(["t-Bravo", "t-Echo"]);
    expect(view.compareWith["t-Charlie"]).toEqual(["t-Delta"]);
    expect(view.compareWith["t-Charlie"]).not.toContain("t-Alpha");
  });

  it("garde un axe sans rencontre à null (affiché « — »)", () => {
    const alpha = publicStatsView(stats(), null, categories).teams.find((t) => t.teamId === "t-Alpha")!;
    expect(alpha.radar).toEqual([{ familyId: "f1", label: "Ballon", value: null }]);
  });

  it("ne recopie que les champs de PublicParticipation, catégories dans l'ordre du tournoi", () => {
    const extra = { ...participation, qpv: 3, licences: 7 } as unknown as PublicParticipation;
    const p = publicStatsView(stats(), extra, categories).participation!;
    expect(Object.keys(p).sort()).toEqual(
      ["averageAge", "boys", "byCategory", "cities", "girls", "players", "teams"].sort(),
    );
    expect(p.byCategory.map((c) => c.categoryId)).toEqual(["u13", "mixte"]);
    expect(Object.keys(p.byCategory[0]).sort()).toEqual(["categoryId", "label", "players", "teams"]);
  });

  it("évolution du rang : une série par équipe du groupe, rang par tour (null si absent)", () => {
    const [u13, mixte] = publicStatsView(stats(), null, categories).rankEvolution;
    expect(u13.rounds).toEqual([1, 2]);
    expect(u13.series).toEqual([
      { teamId: "t-Bravo", label: "Bravo", ranks: [2, 1] },
      { teamId: "t-Alpha", label: "Alpha", ranks: [1, 2] },
      { teamId: "t-Echo", label: "Echo", ranks: [null, 3] },
    ]);
    expect(mixte.rounds).toEqual([]);
  });

  it("faits marquants avec les noms d'équipes ; atelier le plus disputé signalé", () => {
    const view = publicStatsView(stats(), null, categories);
    expect(view.highlights[0]).toEqual({
      groupId: "u13",
      label: "U13",
      bestAttack: { team: "Bravo", goalsFor: 9 },
      bestDefense: { team: "Alpha", goalsAgainst: 1 },
      biggestWin: { winner: "Bravo", loser: "Echo", gap: 4, workshop: "Foot" },
    });
    expect(view.highlights[1].bestAttack).toBeNull();
    expect(view.workshops.map((w) => [w.workshopId, w.closest])).toEqual([
      ["w1", true],
      ["w2", false],
    ]);
  });

  it("badge de catégorie seulement dans un groupe qui mêle plusieurs catégories", () => {
    const s = stats();
    s.teams[0] = team("Delta", "mixte", 2, { categoryId: "fem" });
    const view = publicStatsView(s, null, categories);
    expect(view.teams.find((t) => t.name === "Delta")!.category).toEqual({ label: "Féminine", colorIndex: 1 });
    expect(view.teams.find((t) => t.name === "Charlie")!.category).toEqual({ label: "Mixte", colorIndex: 2 });
    expect(view.teams.find((t) => t.name === "Alpha")!.category).toBeNull();
  });
});

describe("publicStatsResult", () => {
  const ok = () => ({ ok: true as const, stats: stats() });

  it("participation lisible : vue prête avec la section", () => {
    const r = publicStatsResult(ok(), { data: participation, error: null }, categories);
    expect(r.kind === "ready" && r.view.participation?.players).toBe(12);
  });

  it("participation en erreur : journalisée, section masquée, sport affiché", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = publicStatsResult(ok(), { data: null, error: { message: "boom" } }, categories);
    expect(r.kind).toBe("ready");
    expect(r.kind === "ready" && r.view.participation).toBeNull();
    expect(r.kind === "ready" && r.view.teams).toHaveLength(5);
    expect(log).toHaveBeenCalledWith("public_participation_stats", "boom");
    log.mockRestore();
  });

  it("participation illisible : journalisée, section masquée", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = publicStatsResult(ok(), { data: { teams: "beaucoup" }, error: null }, categories);
    expect(r.kind === "ready" && r.view.participation).toBeNull();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });

  it("statistiques sportives absentes : erreur avec leur raison, participation conservée", () => {
    const shown = publicStatsView(stats(), participation, categories).participation;
    expect(
      publicStatsResult({ ok: false, reason: "no_schedule" }, { data: participation, error: null }, categories),
    ).toEqual({ kind: "error", reason: "no_schedule", participation: shown });
    expect(
      publicStatsResult({ ok: false, reason: "read_error" }, { data: participation, error: null }, categories),
    ).toEqual({ kind: "error", reason: "read_error", participation: shown });
  });

  it("statistiques sportives absentes, participation sous le seuil ou en erreur : null", () => {
    expect(publicStatsResult({ ok: false, reason: "no_schedule" }, { data: null, error: null }, categories)).toEqual({
      kind: "error",
      reason: "no_schedule",
      participation: null,
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      publicStatsResult({ ok: false, reason: "read_error" }, { data: null, error: { message: "boom" } }, categories),
    ).toEqual({ kind: "error", reason: "read_error", participation: null });
    log.mockRestore();
  });
});

import { describe, expect, it } from "vitest";
import type { TieBreaker } from "@/domain/ranking/standings";
import type { PlayGroup } from "@/domain/schedule/groups";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { buildClosure } from "@/lib/closure/results";
import type { PublicFinalMatch, PublicFinals, PublicFinalsCategory } from "@/lib/finals/schemas";
import type { PublicResults } from "@/lib/results/schemas";

const NOW = new Date("2026-06-21T00:00:00Z");

const team = (n: number, categoryId: string, groupId: string): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId,
  status: "confirmed",
});
const workshop = (id: string): WorkshopRef => ({
  id,
  label: `Atelier ${id}`,
  locationLabel: `Terrain ${id}`,
  ruleType: "versus",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
});

type Pairing = [round: number, workshop: string, a: number, b: number];

function snapshotOf(opts: {
  categories: { id: string; label: string }[];
  teams: TeamRef[];
  groups: PlayGroup[];
  pairings: Pairing[];
  breaks?: ScheduleDraft["breaks"];
  extraMatches?: ScheduleDraft["matches"];
}) {
  const groupOf = new Map(opts.teams.map((t) => [t.id, t.groupId]));
  const matches: ScheduleDraft["matches"] = opts.pairings.map(([round, w, a, b]) => ({
    phase: "rotation",
    round,
    workshopId: w,
    groupId: groupOf.get(`t${a}`)!,
    teams: [
      { teamId: `t${a}`, position: 1 },
      { teamId: `t${b}`, position: 2 },
    ],
  }));
  matches.push(...(opts.extraMatches ?? []));
  const rounds = Math.max(...opts.pairings.map((p) => p[0]));
  return buildSnapshot(
    {
      settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
      roundMinutes: 10,
      days: [
        { dayIndex: 1, date: "2026-06-20", startTime: "09:00", targetEndTime: null, roundCount: rounds, categoryIds: null },
      ],
      breaks: opts.breaks ?? [],
      matches,
    },
    {
      tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-20" },
      teams: opts.teams,
      workshops: [...new Set([...opts.pairings.map((p) => p[1]), ...(opts.extraMatches ?? []).map((m) => m.workshopId)])].map(
        workshop,
      ),
      categories: opts.categories,
      groups: opts.groups,
      generatedAt: "2026-06-14T07:00:00.000Z",
    },
  );
}

type Result = PublicResults["results"][number];

/** Duel saisi : `sa`-`sb` (victoire 3, nul 1, défaite 0) ; `forfeit` : l'équipe B déclarée forfait. */
function duel(groupId: string, [round, w, a, b]: Pairing, sa: number, sb: number, forfeit = false): Result {
  const side = (teamId: string, gf: number, ga: number, isForfeit: boolean) => ({
    teamId,
    score: gf,
    points: gf > ga ? 3 : gf === ga ? 1 : 0,
    outcome: (gf > ga ? "win" : gf === ga ? "draw" : "loss") as "win" | "draw" | "loss",
    goalsFor: gf,
    goalsAgainst: ga,
    forfeit: isForfeit,
    card: null,
  });
  return {
    matchId: `m-${round}-${w}`,
    phase: "rotation",
    round,
    breakIndex: null,
    workshopId: w,
    groupId,
    updatedAt: "2026-06-20T10:00:00Z",
    teams: [side(`t${a}`, sa, sb, false), side(`t${b}`, sb, sa, forfeit)],
  };
}

function publicResults(
  results: Result[],
  teams: TeamRef[],
  tieBreakers: TieBreaker[],
  status: PublicResults["teamStatus"] = {},
): PublicResults {
  return {
    results,
    story: [],
    teamStatus: { ...Object.fromEntries(teams.map((t) => [t.id, "confirmed" as const])), ...status },
    forfeitSince: {},
    draws: {},
    forfeits: [],
    classicWorkshopIds: [],
    tieBreakers,
    bonus: {},
  };
}

const finalsOf = (categories: PublicFinalsCategory[], groups: PlayGroup[] = []): PublicFinals => ({
  seeding: "ranking",
  versus: { win: 3, draw: 1, loss: 0, tieCountsAsWin: false },
  groups,
  categories,
});

const finalMatch = (p: Partial<PublicFinalMatch> = {}): PublicFinalMatch => ({
  id: "f0",
  idx: 0,
  round: 1,
  stage: "main",
  label: "Finale",
  teamA: "t1",
  teamB: "t2",
  sourceA: { kind: "seed", seed: 1 },
  sourceB: { kind: "seed", seed: 2 },
  places: [1, 2],
  winner: null,
  decidedBy: null,
  forfeitTeam: null,
  shootoutA: null,
  shootoutB: null,
  done: false,
  periods: [
    {
      idx: 0,
      label: "Foot à 5",
      workshopId: "w1",
      minutes: 6,
      mode: "score",
      extra: false,
      scoreA: null,
      scoreB: null,
      winnerSide: null,
      launchedAt: null,
      entered: false,
    },
  ],
  ...p,
});

// ---------------------------------------------------------------------------
// Catégorie seule : 4 équipes, 3 tours (toutes se rencontrent).
// ---------------------------------------------------------------------------

const soloTeams = [1, 2, 3, 4].map((n) => team(n, "A", "A"));
const soloPairings: Pairing[] = [
  [1, "w1", 1, 2],
  [1, "w2", 3, 4],
  [2, "w1", 1, 3],
  [2, "w2", 2, 4],
  [3, "w1", 1, 4],
  [3, "w2", 2, 3],
];
const soloSnapshot = snapshotOf({
  categories: [{ id: "A", label: "11-14 ans" }],
  teams: soloTeams,
  groups: [],
  pairings: soloPairings,
});
/** Le plus petit numéro gagne 3-1 : t1 9 pts, t2 6, t3 3, t4 0. */
const soloAllPlayed = soloPairings.map((p) => duel("A", p, 3, 1));

describe("buildClosure — catégorie seule", () => {
  it("aucun résultat : unité incomplète, toutes les rencontres manquantes, aucune proposition", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults([], soloTeams, ["points"]),
      finals: null,
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.units).toHaveLength(1);
    expect(c.units[0]).toMatchObject({
      id: "A",
      label: "11-14 ans",
      categoryIds: ["A"],
      complete: false,
      gaps: { missingMatches: soloSnapshot.matches.length, finals: "none" },
    });
    expect(c.proposals).toEqual([{ categoryId: "A", teamId: null, why: "incomplete" }]);
    expect(c.matches).toEqual([]);
  });

  it("aucun résultat : podium vide (le classement reste)", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults([], soloTeams, ["points"]),
      finals: finalsOf([]),
      tieBreakers: ["points"],
      finalsFormat: "final",
      now: NOW,
    });
    expect(c.units[0].podium).toEqual([]);
    expect(c.units[0].finalRows).toHaveLength(4);
  });

  it("quelques résultats seulement : incomplète, podium gardé", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed.slice(0, 2), soloTeams, ["points"]),
      finals: null,
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.units[0]).toMatchObject({ complete: false, gaps: { missingMatches: 4, finals: "none" } });
    expect(c.units[0].podium.length).toBeGreaterThan(0);
  });

  it("format personnalisé : traité comme sans phase finale", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed, soloTeams, ["points"]),
      finals: finalsOf([]),
      tieBreakers: ["points"],
      finalsFormat: "custom",
      now: NOW,
    });
    expect(c.units[0]).toMatchObject({ complete: true, gaps: { missingMatches: 0, finals: "none" } });
    expect(c.proposals).toEqual([{ categoryId: "A", teamId: "t1", why: null }]);
  });

  it("tout joué sans phase finale : complète, podium = 3 premiers préliminaires, 1re équipe proposée", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed, soloTeams, ["points"]),
      finals: finalsOf([]),
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    const [unit] = c.units;
    expect(unit.complete).toBe(true);
    expect(unit.gaps).toEqual({ missingMatches: 0, finals: "none" });
    expect(unit.podium.map((r) => [r.teamId, r.label])).toEqual([
      ["t1", "1er"],
      ["t2", "2e"],
      ["t3", "3e"],
    ]);
    expect(unit.finalRows.map((r) => r.teamId)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(c.proposals).toEqual([{ categoryId: "A", teamId: "t1", why: null }]);
  });

  it("égalité à la 1re place sans phase finale : aucune équipe proposée d'office", () => {
    // t1 et t2 font match nul : 7 points chacune, à égalité (critère points seul).
    const results = soloPairings.map((p) => (p[2] === 1 && p[3] === 2 ? duel("A", p, 2, 2) : duel("A", p, 3, 1)));
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(results, soloTeams, ["points"]),
      finals: finalsOf([]),
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.units[0].complete).toBe(true);
    expect(c.proposals).toEqual([{ categoryId: "A", teamId: null, why: "tie" }]);
    const draw = c.matches.find((m) => m.round === 1 && m.workshop === "Atelier w1");
    expect(draw?.winner).toBeNull();
  });

  it("phase finale prévue, pas encore qualifiée : incomplète", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed, soloTeams, ["points"]),
      finals: finalsOf([]),
      tieBreakers: ["points"],
      finalsFormat: "final",
      now: NOW,
    });
    expect(c.units[0]).toMatchObject({ complete: false, gaps: { missingMatches: 0, finals: "not_qualified" } });
    expect(c.proposals[0]).toEqual({ categoryId: "A", teamId: null, why: "incomplete" });
  });

  const seeds = [
    { seed: 1, teamId: "t1", prelimRank: 1, categoryId: "A" },
    { seed: 2, teamId: "t2", prelimRank: 2, categoryId: "A" },
  ];
  const bracket = (m: PublicFinalMatch): PublicFinalsCategory => ({
    categoryId: "A",
    unitId: "A",
    label: "11-14 ans",
    seeds,
    matches: [m],
  });

  it("phase finale qualifiée non terminée : en cours, incomplète", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed, soloTeams, ["points"]),
      finals: finalsOf([bracket(finalMatch())]),
      tieBreakers: ["points"],
      finalsFormat: "final",
      now: NOW,
    });
    expect(c.units[0]).toMatchObject({ complete: false, gaps: { missingMatches: 0, finals: "in_progress" } });
    expect(c.proposals[0].why).toBe("incomplete");
  });

  it("phase finale terminée : places de la phase finale, vainqueur de la finale proposé", () => {
    const done = finalMatch({
      winner: "t2",
      decidedBy: "score",
      done: true,
      periods: [{ ...finalMatch().periods[0], scoreA: 1, scoreB: 2, entered: true }],
    });
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed, soloTeams, ["points"]),
      finals: finalsOf([bracket(done)]),
      tieBreakers: ["points"],
      finalsFormat: "final",
      now: NOW,
    });
    const [unit] = c.units;
    expect(unit).toMatchObject({ complete: true, gaps: { missingMatches: 0, finals: "done" } });
    expect(unit.finalRows.map((r) => [r.teamId, r.finalPlace])).toEqual([
      ["t2", 1],
      ["t1", 2],
      ["t3", 3],
      ["t4", 4],
    ]);
    expect(unit.podium.map((r) => r.teamId)).toEqual(["t2", "t1", "t3"]);
    expect(c.proposals).toEqual([{ categoryId: "A", teamId: "t2", why: null }]);
    // Phase finale après les préliminaires : score cumulé, atelier de la première période.
    expect(c.matches.at(-1)).toEqual({
      phase: "final",
      round: 1,
      workshop: "Atelier w1",
      group: "11-14 ans",
      label: "Finale",
      teams: [
        { name: "Équipe 1", score: 1, forfeit: false },
        { name: "Équipe 2", score: 2, forfeit: false },
      ],
      winner: 1,
      decidedBy: "score",
    });
    expect(c.matches[0]).toMatchObject({ phase: "preliminary", winner: 0, decidedBy: null });
  });

  it("rencontres : préliminaires triées par tour puis phase finale ; forfait marqué", () => {
    // Saisies dans le désordre ; t4 forfait au tour 2.
    const results = [...soloAllPlayed].reverse().map((r) => (r.round === 2 && r.workshopId === "w2" ? duel("A", [2, "w2", 2, 4], 5, 0, true) : r));
    const done = finalMatch({
      winner: "t1",
      decidedBy: "forfeit",
      forfeitTeam: "t2",
      done: true,
    });
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(results, soloTeams, ["points"]),
      finals: finalsOf([bracket(done)]),
      tieBreakers: ["points"],
      finalsFormat: "final",
      now: NOW,
    });
    expect(c.matches.map((m) => `${m.phase}:${m.round}`)).toEqual([
      "preliminary:1",
      "preliminary:1",
      "preliminary:2",
      "preliminary:2",
      "preliminary:3",
      "preliminary:3",
      "final:1",
    ]);
    expect(c.matches.slice(0, 2).map((m) => m.workshop)).toEqual(["Atelier w1", "Atelier w2"]);
    const forfeit = c.matches.find((m) => m.round === 2 && m.workshop === "Atelier w2" && m.phase === "preliminary");
    expect(forfeit?.teams).toEqual([
      { name: "Équipe 2", score: 5, forfeit: false },
      { name: "Équipe 4", score: 0, forfeit: true },
    ]);
    expect(c.matches.at(-1)?.teams).toEqual([
      { name: "Équipe 1", score: null, forfeit: false },
      { name: "Équipe 2", score: null, forfeit: true },
    ]);
    expect(c.matches.at(-1)).toMatchObject({ winner: 0, decidedBy: "forfeit" });
    expect(forfeit).toMatchObject({ winner: 0, decidedBy: null });
  });
});

// ---------------------------------------------------------------------------
// Groupe Mixte (t1-t4) + Féminine (t5-t6), 3 tours de 3 rencontres.
// ---------------------------------------------------------------------------

const G = "g-mixte-feminine";
const mergedCategories = [
  { id: "mixte", label: "Mixte" },
  { id: "feminine", label: "Féminine" },
];
const mergedTeams = [
  ...[1, 2, 3, 4].map((n) => team(n, "mixte", G)),
  ...[5, 6].map((n) => team(n, "feminine", G)),
];
const mergedPairings: Pairing[] = [
  [1, "w1", 1, 2],
  [1, "w2", 3, 5],
  [1, "w3", 4, 6],
  [2, "w1", 1, 5],
  [2, "w2", 2, 6],
  [2, "w3", 3, 4],
  [3, "w1", 1, 6],
  [3, "w2", 2, 3],
  [3, "w3", 4, 5],
];
/**
 * Le plus petit numéro gagne 3-1, sauf t5 qui gagne toujours 2-0 et t1 qui bat t6 5-0.
 * Groupe (points, différence) : t5 9, t1 6 (+5), t2 6 (+2), t3 et t4 3 (−2), t6 0.
 */
const mergedResults = mergedPairings.map((p) => {
  const [, , a, b] = p;
  if (b === 5) return duel(G, p, 0, 2);
  if (a === 1 && b === 6) return duel(G, p, 5, 0);
  return duel(G, p, 3, 1);
});
const mergedTieBreakers: TieBreaker[] = ["points", "goal_difference"];

function mergedClosure(finalsMerged: boolean) {
  const groups: PlayGroup[] = [{ id: G, categoryIds: ["mixte", "feminine"], finalsMerged }];
  return buildClosure({
    snapshot: snapshotOf({ categories: mergedCategories, teams: mergedTeams, groups, pairings: mergedPairings }),
    results: publicResults(mergedResults, mergedTeams, mergedTieBreakers),
    finals: finalsOf([], groups),
    tieBreakers: mergedTieBreakers,
    finalsFormat: "none",
    now: NOW,
  });
}

describe("buildClosure — groupes de rencontre", () => {
  it("fusionné jusqu'à la fin : une unité, un podium, une proposition par catégorie", () => {
    const c = mergedClosure(true);
    expect(c.units).toHaveLength(1);
    const [unit] = c.units;
    expect(unit).toMatchObject({ id: G, label: "Mixte + Féminine", categoryIds: ["mixte", "feminine"], complete: true });
    expect(unit.podium.map((r) => [r.teamId, r.label, r.categoryId])).toEqual([
      ["t5", "1er", "feminine"],
      ["t1", "2e", "mixte"],
      ["t2", "3e", "mixte"],
    ]);
    expect(unit.finalRows.map((r) => r.teamId)).toEqual(["t5", "t1", "t2", "t3", "t4", "t6"]);
    expect(c.proposals).toEqual([
      { categoryId: "mixte", teamId: "t1", why: null },
      { categoryId: "feminine", teamId: "t5", why: null },
    ]);
  });

  it("première phase seulement : une unité par catégorie, classement filtré renuméroté", () => {
    const c = mergedClosure(false);
    expect(c.units.map((u) => [u.id, u.label, u.categoryIds])).toEqual([
      ["mixte", "Mixte", ["mixte"]],
      ["feminine", "Féminine", ["feminine"]],
    ]);
    const [mixte, feminine] = c.units;
    expect(mixte.finalRows.map((r) => [r.teamId, r.rank])).toEqual([
      ["t1", 1],
      ["t2", 2],
      ["t3", 3],
      ["t4", 3],
    ]);
    expect(feminine.finalRows.map((r) => [r.teamId, r.rank])).toEqual([
      ["t5", 1],
      ["t6", 2],
    ]);
    expect(mixte.podium.map((r) => r.teamId)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(feminine.podium.map((r) => r.teamId)).toEqual(["t5", "t6"]);
    expect(c.proposals).toEqual([
      { categoryId: "mixte", teamId: "t1", why: null },
      { categoryId: "feminine", teamId: "t5", why: null },
    ]);
  });

  it("rencontres manquantes comptées par catégorie dans un groupe en première phase seulement", () => {
    const groups: PlayGroup[] = [{ id: G, categoryIds: ["mixte", "feminine"], finalsMerged: false }];
    // Tour 3 non saisi : t1-t6 (les deux catégories), t2-t3 (Mixte), t4-t5 (les deux).
    const c = buildClosure({
      snapshot: snapshotOf({ categories: mergedCategories, teams: mergedTeams, groups, pairings: mergedPairings }),
      results: publicResults(
        mergedResults.filter((r) => r.round !== 3),
        mergedTeams,
        mergedTieBreakers,
      ),
      finals: finalsOf([], groups),
      tieBreakers: mergedTieBreakers,
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.units.map((u) => [u.id, u.gaps.missingMatches, u.complete])).toEqual([
      ["mixte", 3, false],
      ["feminine", 2, false],
    ]);
    expect(c.proposals.map((p) => p.why)).toEqual(["incomplete", "incomplete"]);
  });
});

describe("buildClosure — cas particuliers", () => {
  it("unité sans aucune rencontre ni phase finale : incomplète, aucune proposition", () => {
    const teams = [...soloTeams, team(5, "B", "B"), team(6, "B", "B")];
    // Catégorie B sans rencontre au planning (l'instantané ne la porterait pas : ajoutée à la main).
    const snapshot = {
      ...soloSnapshot,
      categories: [...soloSnapshot.categories, { id: "B", label: "15-17 ans", groupId: "B" }],
      teams: [...soloSnapshot.teams, ...[5, 6].map((n) => ({ teamId: `t${n}`, number: n, name: `Équipe ${n}`, categoryId: "B" }))],
    };
    const c = buildClosure({
      snapshot,
      results: publicResults(soloAllPlayed, teams, ["points"]),
      finals: finalsOf([]),
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.units.map((u) => [u.id, u.complete, u.gaps.missingMatches])).toEqual([
      ["A", true, 0],
      ["B", false, 0],
    ]);
    expect(c.units[1].podium).toEqual([]);
    expect(c.proposals[1]).toEqual({ categoryId: "B", teamId: null, why: "incomplete" });
  });

  it("résultat dont les équipes ne sont qu'une partie de la rencontre : non relié", () => {
    const partial = duel("A", soloPairings[0], 3, 1);
    partial.teams = partial.teams.slice(0, 1);
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults([partial, ...soloAllPlayed.slice(1)], soloTeams, ["points"]),
      finals: null,
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.units[0].gaps.missingMatches).toBe(1);
    expect(c.units[0].complete).toBe(false);
  });

  it("rupture : rencontre du planning reliée, rencontre libre listée après les tours", () => {
    const snapshot = snapshotOf({
      categories: [{ id: "A", label: "11-14 ans" }],
      teams: soloTeams,
      groups: [],
      pairings: soloPairings,
      breaks: [
        {
          dayIndex: 1,
          afterRound: 3,
          kind: "rupture",
          label: "Duels",
          minutes: 20,
          workshopId: "wr",
          ruptureFormat: "duels",
          sortOrder: 0,
        },
      ],
      extraMatches: [
        {
          phase: "rupture",
          breakIndex: 0,
          workshopId: "wr",
          groupId: "A",
          teams: [
            { teamId: "t1", position: 1 },
            { teamId: "t4", position: 2 },
          ],
        },
      ],
    });
    const rupture = (a: number, b: number): Result => ({
      ...duel("A", [0, "wr", a, b], 2, 1),
      matchId: `r-${a}-${b}`,
      phase: "rupture",
      round: null,
      breakIndex: 0,
    });
    const base = { snapshot, finals: null, tieBreakers: ["points"] as TieBreaker[], finalsFormat: "none" as const, now: NOW };
    const before = buildClosure({ ...base, results: publicResults(soloAllPlayed, soloTeams, ["points"]) });
    expect(before.units[0].gaps.missingMatches).toBe(1);
    const c = buildClosure({
      ...base,
      results: publicResults([rupture(2, 3), rupture(1, 4), ...soloAllPlayed], soloTeams, ["points"]),
    });
    expect(c.units[0].gaps.missingMatches).toBe(0);
    expect(c.units[0].complete).toBe(true);
    expect(c.matches.map((m) => [m.phase, m.round, m.label, m.teams.map((t) => t.name).join("-")]).slice(-3)).toEqual([
      ["preliminary", 3, null, "Équipe 2-Équipe 3"],
      ["preliminary", null, "Duels", "Équipe 1-Équipe 4"],
      ["preliminary", null, "Duels", "Équipe 2-Équipe 3"],
    ]);
  });

  it("atelier fermé : ses rencontres ne manquent pas, ne sont pas listées et ne comptent pas", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      // w2 fermé : son résultat saisi (t3 bat t4) est neutralisé.
      results: publicResults(
        soloAllPlayed.filter((r) => r.workshopId === "w1" || r.round === 1),
        soloTeams,
        ["points"],
      ),
      finals: null,
      tieBreakers: ["points"],
      finalsFormat: "none",
      live: { delays: [], closedWorkshopIds: ["w2"] },
      now: NOW,
    });
    expect(c.units[0]).toMatchObject({ complete: true, gaps: { missingMatches: 0, finals: "none" } });
    expect(c.matches.every((m) => m.workshop === "Atelier w1")).toBe(true);
    expect(c.units[0].finalRows.find((r) => r.teamId === "t3")?.points).toBe(0);
  });

  it("équipe forfait exclue de la proposition nationale", () => {
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed, soloTeams, ["points"], { t1: "forfeit" }),
      finals: finalsOf([]),
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.units[0].finalRows[0]).toMatchObject({ teamId: "t1", forfeit: true });
    expect(c.proposals).toEqual([{ categoryId: "A", teamId: "t2", why: null }]);
  });

  const doubleForfeit = (stage: PublicFinalMatch["stage"]) =>
    buildClosure({
      snapshot: soloSnapshot,
      results: publicResults(soloAllPlayed, soloTeams, ["points"]),
      finals: finalsOf([
        {
          categoryId: "A",
          unitId: "A",
          label: "11-14 ans",
          seeds: [
            { seed: 1, teamId: "t1", prelimRank: 1, categoryId: "A" },
            { seed: 2, teamId: "t2", prelimRank: 2, categoryId: "A" },
          ],
          matches: [
            finalMatch({ stage, places: stage === "pool" ? null : [1, 2], winner: "t1", decidedBy: "forfeit", forfeitTeam: null, done: true }),
          ],
        },
      ]),
      tieBreakers: ["points"],
      finalsFormat: stage === "pool" ? "final_pool" : "final",
      now: NOW,
    }).matches.at(-1);

  it("double forfait en poule finale : aucun vainqueur, les deux équipes forfait", () => {
    expect(doubleForfeit("pool")).toMatchObject({
      winner: null,
      decidedBy: "forfeit",
      teams: [
        { name: "Équipe 1", forfeit: true },
        { name: "Équipe 2", forfeit: true },
      ],
    });
  });

  it("double forfait en élimination directe : vainqueur gardé, les deux équipes forfait", () => {
    expect(doubleForfeit("main")).toMatchObject({
      winner: 0,
      decidedBy: "forfeit",
      teams: [
        { name: "Équipe 1", forfeit: true },
        { name: "Équipe 2", forfeit: true },
      ],
    });
  });

  it("atelier à places (plus de deux équipes) : aucun vainqueur", () => {
    const three = duel("A", soloPairings[0], 3, 1);
    three.teams = [three.teams[0], three.teams[1], { ...three.teams[1], teamId: "t3", outcome: "loss" }];
    three.teams[0] = { ...three.teams[0], outcome: "win" };
    const c = buildClosure({
      snapshot: soloSnapshot,
      results: publicResults([three], soloTeams, ["points"]),
      finals: null,
      tieBreakers: ["points"],
      finalsFormat: "none",
      now: NOW,
    });
    expect(c.matches).toHaveLength(1);
    expect(c.matches[0].teams).toHaveLength(3);
    expect(c.matches[0].winner).toBeNull();
  });
});

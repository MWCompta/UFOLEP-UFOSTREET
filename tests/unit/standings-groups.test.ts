import { describe, expect, it } from "vitest";
import {
  computeStandings,
  filterByCategory,
  qualificationRanking,
  REST_POINTS,
  type ResultRow,
  type StandingInput,
  type StandingRow,
} from "@/domain/ranking/standings";
import type { PlayGroup } from "@/domain/schedule/groups";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { computeMatchPoints } from "@/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES as R } from "@/domain/scoring/rules";
import { publicResultsSchema, staffMatchSchema } from "@/lib/results/schemas";
import { snapshot as soloSnapshot } from "../fixtures/ranking-snapshot";

const MIXTE = "mixte";
const FEMININE = "feminine";
const GROUP = "g-mixte-feminine";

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
const rot = (round: number, workshopId: string, groupId: string, a: number, b: number) => ({
  phase: "rotation" as const,
  round,
  workshopId,
  groupId,
  teams: [
    { teamId: `t${a}`, position: 1 },
    { teamId: `t${b}`, position: 2 },
  ],
});

/** Groupe Mixte (t1-t10) + Féminine (t11-t12), 3 tours de 6 rencontres. */
function mergedSnapshot(groups: PlayGroup[], teams: TeamRef[], matches: ScheduleDraft["matches"], rounds = 3) {
  const workshopIds = [...new Set(matches.map((m) => m.workshopId))];
  return buildSnapshot(
    {
      settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
      roundMinutes: 10,
      days: [
        { dayIndex: 1, date: "2026-06-20", startTime: "09:00", targetEndTime: null, roundCount: rounds, categoryIds: null },
      ],
      breaks: [],
      matches,
    },
    {
      tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-20" },
      teams,
      workshops: workshopIds.map(workshop),
      categories: [
        { id: MIXTE, label: "Mixte" },
        { id: FEMININE, label: "Féminine" },
      ],
      groups,
      generatedAt: "2026-06-14T07:00:00.000Z",
    },
  );
}

const pairings: [number, number][][] = [
  [
    [1, 2],
    [3, 4],
    [5, 6],
    [7, 8],
    [9, 11],
    [10, 12],
  ],
  [
    [1, 3],
    [2, 11],
    [4, 5],
    [6, 7],
    [8, 12],
    [9, 10],
  ],
  [
    [1, 12],
    [2, 3],
    [4, 11],
    [5, 7],
    [6, 8],
    [9, 10],
  ],
];
const twelveMatches = pairings.flatMap((round, i) => round.map(([a, b], w) => rot(i + 1, `w${w + 1}`, GROUP, a, b)));
const twelveTeams = [
  ...Array.from({ length: 10 }, (_, i) => team(i + 1, MIXTE, GROUP)),
  team(11, FEMININE, GROUP),
  team(12, FEMININE, GROUP),
];

/** La plus petite équipe (numéro) gagne 3-1, sauf t11 qui gagne toujours 2-0. */
const results: ResultRow[] = pairings.flatMap((round, i) =>
  round.map(([a, b], w) => {
    const [win, lose] = b === 11 ? [b, a] : [a, b];
    return {
      phase: "rotation" as const,
      round: i + 1,
      breakIndex: null,
      workshopId: `w${w + 1}`,
      groupId: GROUP,
      teams: computeMatchPoints(
        R.versus,
        [
          { teamId: `t${win}`, score: win === 11 ? 2 : 3 },
          { teamId: `t${lose}`, score: win === 11 ? 0 : 1 },
        ],
        { forfeitPoints: 0, forfeitScore: 3 },
      ),
    };
  }),
);

const present = (teams: { teamId: string }[]) => Object.fromEntries(teams.map((t) => [t.teamId, "present" as const]));

const input = (snapshot: StandingInput["snapshot"], over: Partial<StandingInput> = {}): StandingInput => ({
  snapshot,
  results: [],
  story: [],
  teamStatus: present(snapshot.teams),
  forfeitSince: {},
  draws: {},
  classicWorkshopIds: [],
  tieBreakers: ["points", "goal_difference", "goals_for", "draw"],
  restPoints: REST_POINTS,
  now: new Date("2026-06-20T08:00:00+02:00"),
  ...over,
});

const merged = (finalsMerged: boolean): PlayGroup[] => [{ id: GROUP, categoryIds: [MIXTE, FEMININE], finalsMerged }];

describe("computeStandings par groupe", () => {
  const snapshot = mergedSnapshot(merged(false), twelveTeams, twelveMatches);
  const standings = computeStandings(input(snapshot, { results, now: new Date("2026-06-20T12:00:00+02:00") }));

  it("un seul tableau par groupe fusionné, avec la catégorie de chaque ligne", () => {
    expect(Object.keys(standings)).toEqual([GROUP]);
    const rows = standings[GROUP];
    expect(rows).toHaveLength(12);
    expect(rows.filter((r) => r.categoryId === FEMININE).map((r) => r.teamId)).toEqual(["t11", "t12"]);
    expect(rows.filter((r) => r.categoryId === MIXTE)).toHaveLength(10);
  });

  it("filterByCategory : lignes de la catégorie, rangs renumérotés, mêmes points", () => {
    const rows = standings[GROUP];
    const feminine = filterByCategory(rows, FEMININE);
    expect(feminine.map((r) => [r.rank, r.teamId])).toEqual([
      [1, "t11"],
      [2, "t12"],
    ]);
    for (const r of feminine) expect(r.points).toBe(rows.find((x) => x.teamId === r.teamId)!.points);
    expect(rows.find((r) => r.teamId === "t11")!.rank).toBeGreaterThan(1);
  });

  it("qualificationRanking : catégorie filtrée sans fusion jusqu'à la fin, groupe entier sinon", () => {
    expect(qualificationRanking(standings, merged(false), FEMININE)).toEqual(
      filterByCategory(standings[GROUP], FEMININE),
    );
    expect(qualificationRanking(standings, merged(true), GROUP)).toEqual(standings[GROUP]);
  });

  it("le tirage d'égalité est celui du groupe", () => {
    // Sans résultat : tout le groupe à égalité, le tirage du groupe ordonne.
    const order = ["t12", "t3", ...twelveTeams.map((t) => t.id).filter((id) => id !== "t12" && id !== "t3")];
    const rows = computeStandings(input(snapshot, { draws: { [GROUP]: order } }))[GROUP];
    expect(rows.slice(0, 2).map((r) => [r.rank, r.teamId])).toEqual([
      [1, "t12"],
      [2, "t3"],
    ]);
  });
});

describe("filterByCategory", () => {
  const r = (rank: number, teamId: string, categoryId: string) =>
    ({ rank, teamId, categoryId, points: 10 - rank }) as StandingRow;

  it("garde les ex æquo au même rang", () => {
    const rows = [r(1, "a", MIXTE), r(2, "b", FEMININE), r(2, "c", FEMININE), r(4, "d", FEMININE), r(5, "e", MIXTE)];
    expect(filterByCategory(rows, FEMININE).map((x) => [x.rank, x.teamId])).toEqual([
      [1, "b"],
      [1, "c"],
      [3, "d"],
    ]);
  });
});

describe("restSlots par groupe", () => {
  it("une équipe au repos dans son groupe reçoit REST_POINTS, même seule dans sa catégorie", () => {
    // t1, t2 Mixte ; t3 Féminine (seule) : t3 au repos au tour 1, t2 au tour 2.
    const teams = [team(1, MIXTE, GROUP), team(2, MIXTE, GROUP), team(3, FEMININE, GROUP)];
    const snapshot = mergedSnapshot(merged(false), teams, [rot(1, "w1", GROUP, 1, 2), rot(2, "w1", GROUP, 1, 3)], 2);
    const rows = computeStandings(input(snapshot, { now: new Date("2026-06-20T12:00:00+02:00") }))[GROUP];
    const points = (id: string) => rows.find((x) => x.teamId === id)!.points;
    expect(points("t3")).toBe(REST_POINTS);
    expect(points("t2")).toBe(REST_POINTS);
    expect(points("t1")).toBe(0);
  });
});

describe("sans fusion", () => {
  it("un tableau par catégorie, comme aujourd'hui", () => {
    const standings = computeStandings(input(soloSnapshot, { now: new Date("2026-06-21T12:00:00+02:00") }));
    expect(Object.keys(standings)).toEqual(["cA", "cB", "cC"]);
    expect(standings.cB.map((r) => [r.rank, r.teamId, r.points, r.categoryId])).toEqual([
      [1, "t9", 8, "cB"],
      [2, "t5", 4, "cB"],
      [2, "t6", 4, "cB"],
      [2, "t8", 4, "cB"],
      [5, "t7", 0, "cB"],
    ]);
    expect(qualificationRanking(standings, [], "cB")).toEqual(standings.cB);
  });
});

describe("schémas des résultats : groupe de la rencontre", () => {
  const match = { matchId: "m1", phase: "rotation", round: 1, breakIndex: null, workshopId: "w1", teamIds: ["t1"] };

  it("groupId lu tel quel ; categoryId seul (RPC sans groupe) vaut groupId ; ni l'un ni l'autre refusé", () => {
    expect(staffMatchSchema.parse({ ...match, groupId: GROUP, categoryId: null })).toEqual({ ...match, groupId: GROUP });
    expect(staffMatchSchema.parse({ ...match, categoryId: "cA" })).toEqual({ ...match, groupId: "cA" });
    expect(staffMatchSchema.safeParse(match).success).toBe(false);
  });

  it("résultats publics : même repli", () => {
    const base = {
      story: [],
      teamStatus: {},
      forfeitSince: {},
      draws: {},
      forfeits: [],
      classicWorkshopIds: [],
      tieBreakers: [],
      bonus: {},
    };
    const { teamIds: _teamIds, ...row } = match;
    void _teamIds;
    const result = { ...row, updatedAt: "2026-06-20T07:00:00Z", teams: [] };
    expect(publicResultsSchema.parse({ ...base, results: [{ ...result, categoryId: "cA" }] }).results[0].groupId).toBe(
      "cA",
    );
    expect(publicResultsSchema.parse({ ...base, results: [{ ...result, groupId: GROUP }] }).results[0].groupId).toBe(
      GROUP,
    );
  });
});

import { describe, expect, it } from "vitest";
import { computeMatchPoints, type TeamEntry } from "@/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES as R, type ScoringRule } from "@/domain/scoring/rules";
import {
  computeStandings,
  REST_POINTS,
  restSlots,
  type ResultRow,
  type StandingInput,
  type StandingRow,
} from "@/domain/ranking/standings";
import { snapshot } from "../fixtures/ranking-snapshot";

const opts = { forfeitPoints: 0, forfeitScore: 3 };

const row = (
  rule: ScoringRule,
  workshopId: string,
  entries: TeamEntry[],
  over: Partial<ResultRow> = {},
): ResultRow => ({
  phase: "rotation",
  round: 1,
  breakIndex: null,
  workshopId,
  categoryId: "cA",
  teams: computeMatchPoints(rule, entries, opts),
  ...over,
});
const duel = (workshopId: string, a: string, sa: number, b: string, sb: number, over: Partial<ResultRow> = {}) =>
  row(
    R.versus,
    workshopId,
    [
      { teamId: a, score: sa },
      { teamId: b, score: sb },
    ],
    over,
  );

const allPresent = Object.fromEntries(snapshot.teams.map((t) => [t.teamId, "present" as const]));

const input = (over: Partial<StandingInput> = {}): StandingInput => ({
  snapshot,
  results: [],
  story: [],
  teamStatus: allPresent,
  forfeitSince: {},
  draws: {},
  classicWorkshopIds: [],
  tieBreakers: ["points", "goal_difference", "goals_for", "draw"],
  restPoints: REST_POINTS,
  // Avant le premier tour : aucun repos acquis.
  now: new Date("2026-06-20T08:00:00+02:00"),
  ...over,
});

const order = (rows: StandingRow[]) => rows.map((r) => [r.rank, r.teamId]);
const byId = (rows: StandingRow[], id: string) => rows.find((r) => r.teamId === id)!;

describe("REST_POINTS", () => {
  it("vaut la victoire du barème duel par défaut (4)", () => {
    expect(REST_POINTS).toBe(4);
  });
});

describe("restSlots", () => {
  it("liste les équipes sans rencontre à un tour où leur catégorie joue", () => {
    expect(restSlots(snapshot)).toEqual([
      { teamId: "t9", round: 1, dayIndex: 1, end: "2026-06-20T09:10:00+02:00" },
      { teamId: "t8", round: 2, dayIndex: 1, end: "2026-06-20T09:20:00+02:00" },
      { teamId: "t6", round: 3, dayIndex: 1, end: "2026-06-20T09:30:00+02:00" },
      { teamId: "t5", round: 4, dayIndex: 2, end: "2026-06-21T09:10:00+02:00" },
      { teamId: "t9", round: 5, dayIndex: 2, end: "2026-06-21T09:20:00+02:00" },
    ]);
  });

  it("ignore une catégorie exclue du jour par categoryIds", () => {
    const s = {
      ...snapshot,
      days: snapshot.days.map((d) => (d.dayIndex === 2 ? { ...d, categoryIds: ["cC"] } : d)),
    };
    expect(restSlots(s).map((r) => r.round)).toEqual([1, 2, 3]);
  });
});

describe("restSlots : équipe ajoutée en cours de tournoi", () => {
  const rounds = Array.from({ length: 8 }, (_, i) => ({
    round: i + 1,
    dayIndex: 1,
    end: `2026-06-20T${String(10 + i)}:00:00+02:00`,
  }));
  const s = (fromRound?: number) => ({
    days: [{ dayIndex: 1, categoryIds: null }],
    rounds,
    // « late » joue aux tours 5, 7 et 8 : repos au tour 6.
    matches: rounds.map(({ round }) => ({
      phase: "rotation" as const,
      round,
      categoryId: "cA",
      teams: [{ teamId: "t1" }, { teamId: [5, 7, 8].includes(round) ? "late" : "t2" }],
    })),
    teams: [{ teamId: "late", number: 9, name: "Les Loups", categoryId: "cA", ...(fromRound && { fromRound }) }],
    categories: [{ id: "cA", label: "11-14 ans", groupId: "cA" }],
  });

  it("une équipe ajoutée au tour 5 n'a pas de repos avant le tour 5", () => {
    expect(restSlots(s(5)).map((r) => r.round)).toEqual([6]);
  });

  it("sans fromRound, tous les tours sans rencontre sont des repos", () => {
    expect(restSlots(s()).map((r) => r.round)).toEqual([1, 2, 3, 4, 6]);
  });

  it("aucun repos pendant une absence (forfait annulé) ; une absence ouverte court jusqu'à la fin", () => {
    const absent = (absentRounds: [number, number | null][]) => {
      const snapshot = s();
      return { ...snapshot, teams: snapshot.teams.map((t) => ({ ...t, absentRounds })) };
    };
    expect(restSlots(absent([[2, 4]])).map((r) => r.round)).toEqual([1, 4, 6]);
    expect(restSlots(absent([[1, 2], [6, null]])).map((r) => r.round)).toEqual([2, 3, 4]);
  });
});

describe("computeStandings : repos", () => {
  it("compte le repos seulement une fois le tour terminé (end ≤ now)", () => {
    const at = (iso: string) => computeStandings(input({ now: new Date(iso) })).cB;
    let cB = at("2026-06-20T09:15:00+02:00");
    expect(byId(cB, "t9").points).toBe(4);
    expect(byId(cB, "t8").points).toBe(0);
    cB = at("2026-06-20T09:20:00+02:00");
    expect(byId(cB, "t8").points).toBe(4);
    const t9 = byId(at("2026-06-21T18:00:00+02:00"), "t9");
    expect(t9).toMatchObject({ points: 8, played: 0, wins: 0, draws: 0, losses: 0, goalDiff: 0, goalsFor: 0 });
  });

  it("vaut restPoints", () => {
    const cB = computeStandings(input({ now: new Date("2026-06-20T09:15:00+02:00"), restPoints: 7 })).cB;
    expect(byId(cB, "t9").points).toBe(7);
  });

  it("forfait à 10:00 : repos d'avant gardé, après non", () => {
    const cB = computeStandings(
      input({
        now: new Date("2026-06-21T18:00:00+02:00"),
        teamStatus: { ...allPresent, t9: "forfeit" },
        forfeitSince: { t9: "2026-06-20T10:00:00+02:00" },
      }),
    ).cB;
    expect(byId(cB, "t9")).toMatchObject({ points: 4, forfeit: true });
  });

  it("aucun repos pour la catégorie qui joue sans bye", () => {
    const st = computeStandings(input({ now: new Date("2026-06-21T18:00:00+02:00") }));
    expect(st.cA.every((r) => r.points === 0)).toBe(true);
    expect(st.cC.every((r) => r.points === 0)).toBe(true);
  });
});

describe("computeStandings : agrégats", () => {
  it("cumule points, jouées, V/N/D, différence ; « none » jouée sans V/N/D ; forfait = défaite", () => {
    const results = [
      duel("w1", "t1", 3, "t2", 0),
      duel("w2", "t3", 2, "t4", 2),
      row(R.ranking, "w1", [
        { teamId: "t1", place: 1 },
        { teamId: "t2", place: 2 },
        { teamId: "t3", place: 3 },
      ]),
      row(R.versus, "w2", [{ teamId: "t4", forfeit: true }, { teamId: "t2" }]),
    ];
    const cA = computeStandings(input({ results })).cA;
    expect(byId(cA, "t1")).toMatchObject({ points: 10, played: 2, wins: 2, draws: 0, losses: 0, goalDiff: 3 });
    expect(byId(cA, "t2")).toMatchObject({
      points: 2 + 4 + 4,
      played: 3,
      wins: 1,
      draws: 0,
      losses: 1,
      goalDiff: -3 + 3,
      goalsFor: 3,
    });
    expect(byId(cA, "t3")).toMatchObject({ points: 5, played: 2, wins: 0, draws: 1, losses: 0, goalsFor: 2 });
    expect(byId(cA, "t4")).toMatchObject({ points: 2, played: 2, wins: 0, draws: 1, losses: 1, goalDiff: -3 });
  });

  it("11 Story : +6 aux points sans changer les rencontres jouées", () => {
    const cA = computeStandings(
      input({ results: [duel("w1", "t1", 1, "t2", 0)], story: [{ teamId: "t2", points: 6 }] }),
    ).cA;
    expect(byId(cA, "t2")).toMatchObject({ points: 8, played: 1, wins: 0, losses: 1 });
  });

  it("bonus : s'ajoute aux points, expose la part bonus, change le rang", () => {
    const results = [duel("w1", "t1", 3, "t2", 0), duel("w2", "t3", 5, "t4", 4)];
    const without = computeStandings(input({ results })).cA;
    expect(order(without)[0]).toEqual([1, "t1"]);
    const withBonus = computeStandings(input({ results, bonus: { t3: 4 } })).cA;
    expect(order(withBonus)).toEqual([
      [1, "t3"],
      [2, "t1"],
      [3, "t4"],
      [4, "t2"],
    ]);
    expect(byId(withBonus, "t3")).toMatchObject({ bonus: 4, points: byId(without, "t3").points + 4, played: 1 });
    expect(byId(withBonus, "t1").bonus).toBe(0);
  });

  it("équipe forfait présente avec forfeit: true ; équipe sans statut retenu absente", () => {
    const status: StandingInput["teamStatus"] = { ...allPresent };
    delete status.t3;
    const cA = computeStandings(input({ teamStatus: { ...status, t2: "forfeit", t1: "confirmed" } })).cA;
    expect(cA.map((r) => r.teamId)).toEqual(["t1", "t2", "t4"]);
    expect(byId(cA, "t2").forfeit).toBe(true);
    expect(byId(cA, "t1")).toMatchObject({ forfeit: false, number: 1, name: "Équipe 1" });
  });

  it("une catégorie par clé, y compris sans résultat", () => {
    expect(Object.keys(computeStandings(input())).sort()).toEqual(["cA", "cB", "cC"]);
  });
});

describe("computeStandings : départage", () => {
  it("égalité de points départagée par la différence", () => {
    const cA = computeStandings(input({ results: [duel("w1", "t1", 3, "t2", 0), duel("w2", "t3", 5, "t4", 4)] })).cA;
    expect(order(cA)).toEqual([
      [1, "t1"],
      [2, "t3"],
      [3, "t4"],
      [4, "t2"],
    ]);
  });

  it("puis par les marqués", () => {
    const cA = computeStandings(input({ results: [duel("w1", "t1", 2, "t2", 0), duel("w2", "t3", 3, "t4", 1)] })).cA;
    expect(order(cA)).toEqual([
      [1, "t3"],
      [2, "t1"],
      [3, "t4"],
      [4, "t2"],
    ]);
  });

  it("wins : nombre de victoires", () => {
    // t1 : 2 victoires (4 + 4) ; t2 : réussite coop (4) + 11 Story 4 = 8, une victoire.
    const results = [
      duel("w1", "t1", 1, "t3", 0),
      duel("w2", "t1", 1, "t4", 0),
      row(R.cooperation, "w1", [{ teamId: "t2", success: true }]),
    ];
    const cA = computeStandings(
      input({ results, story: [{ teamId: "t2", points: 4 }], tieBreakers: ["points", "wins"] }),
    ).cA;
    expect(order(cA).slice(0, 2)).toEqual([
      [1, "t1"],
      [2, "t2"],
    ]);
  });

  it("head_to_head à 3 équipes qui se sont toutes rencontrées", () => {
    const results = [duel("w1", "t1", 2, "t2", 0), duel("w1", "t1", 2, "t3", 0), duel("w2", "t2", 2, "t3", 0)];
    const cA = computeStandings(
      input({
        results,
        story: [
          { teamId: "t2", points: 2 },
          { teamId: "t3", points: 4 },
        ],
        tieBreakers: ["points", "head_to_head"],
      }),
    ).cA;
    expect(cA.slice(0, 3).map((r) => r.points)).toEqual([8, 8, 8]);
    expect(order(cA)).toEqual([
      [1, "t1"],
      [2, "t2"],
      [3, "t3"],
      [4, "t4"],
    ]);
  });

  it("head_to_head ignoré si elles ne se sont pas toutes rencontrées", () => {
    const results = [duel("w1", "t3", 2, "t1", 0), duel("w1", "t3", 2, "t2", 0)];
    const cA = computeStandings(
      input({
        results,
        story: [
          { teamId: "t1", points: 6 },
          { teamId: "t2", points: 6 },
        ],
        tieBreakers: ["points", "head_to_head"],
      }),
    ).cA;
    expect(cA.slice(0, 3).map((r) => r.points)).toEqual([8, 8, 8]);
    expect(order(cA)).toEqual([
      [1, "t1"],
      [1, "t2"],
      [1, "t3"],
      [4, "t4"],
    ]);
  });

  it("classic_points : points des ateliers classiques en rotation seulement", () => {
    const results = [
      duel("w1", "t1", 1, "t3", 0),
      duel("w2", "t2", 1, "t4", 0),
      // Rupture sur un atelier classique : ne compte pas dans classic_points.
      duel("w1", "t2", 0, "t4", 0, { phase: "rupture", round: null, breakIndex: 0 }),
      duel("w1", "t1", 0, "t3", 0, { phase: "rupture", round: null, breakIndex: 0 }),
    ];
    const cA = computeStandings(
      input({ results, classicWorkshopIds: ["w1"], tieBreakers: ["points", "classic_points"] }),
    ).cA;
    expect(order(cA)).toEqual([
      [1, "t1"],
      [2, "t2"],
      [3, "t3"],
      [4, "t4"],
    ]);
    const plain = computeStandings(
      input({ results, classicWorkshopIds: ["w2"], tieBreakers: ["points", "classic_points"] }),
    ).cA;
    expect(order(plain)).toEqual([
      [1, "t2"],
      [2, "t1"],
      [3, "t4"],
      [4, "t3"],
    ]);
  });

  it("égalité totale sans tirage : même rang, ordre par numéro", () => {
    const s = { ...snapshot, teams: snapshot.teams.map((t) => (t.teamId === "t1" ? { ...t, number: 12 } : t)) };
    const cA = computeStandings(input({ snapshot: s })).cA;
    expect(order(cA)).toEqual([
      [1, "t2"],
      [1, "t3"],
      [1, "t4"],
      [1, "t1"],
    ]);
  });

  it("tirage enregistré : rangs distincts dans l'ordre du tirage", () => {
    const cA = computeStandings(input({ draws: { cA: ["t3", "t1", "t4", "t2"] } })).cA;
    expect(order(cA)).toEqual([
      [1, "t3"],
      [2, "t1"],
      [3, "t4"],
      [4, "t2"],
    ]);
  });

  it("tirage partiel : les équipes absentes du tirage restent à égalité, après les tirées", () => {
    const cA = computeStandings(input({ draws: { cA: ["t3", "t1"] } })).cA;
    expect(order(cA)).toEqual([
      [1, "t3"],
      [2, "t1"],
      [3, "t2"],
      [3, "t4"],
    ]);
  });

  it("le tirage ne s'applique qu'en cas d'égalité sur les critères précédents", () => {
    const cA = computeStandings(
      input({ results: [duel("w1", "t2", 1, "t1", 0)], draws: { cA: ["t1", "t2", "t3", "t4"] } }),
    ).cA;
    expect(order(cA)).toEqual([
      [1, "t2"],
      [2, "t1"],
      [3, "t3"],
      [4, "t4"],
    ]);
  });

  it("les points priment même s'ils ne sont pas dans la liste", () => {
    const cA = computeStandings(input({ results: [duel("w1", "t4", 1, "t1", 0)], tieBreakers: ["draw"] })).cA;
    expect(cA[0].teamId).toBe("t4");
  });
});

describe("computeStandings : ateliers fermés", () => {
  const results = [duel("w1", "t1", 3, "t2", 0), duel("w2", "t3", 2, "t4", 1)];
  const cA = (over: Partial<StandingInput> = {}) => computeStandings(input({ results, ...over })).cA;

  it("ignore les résultats de l'atelier fermé (points, joués, V/N/D, buts)", () => {
    const rows = cA({ closedWorkshopIds: ["w1"] });
    expect(byId(rows, "t1")).toMatchObject({ points: 0, played: 0, wins: 0, losses: 0, goalsFor: 0, goalDiff: 0 });
    expect(byId(rows, "t2")).toMatchObject({ points: 0, played: 0, losses: 0 });
    expect(byId(rows, "t3").played).toBe(1);
    expect(rows[0].teamId).toBe("t3");
  });

  it("retirer la fermeture rétablit le classement à l'identique", () => {
    expect(cA({ closedWorkshopIds: [] })).toEqual(cA());
    expect(cA({ closedWorkshopIds: undefined })).toEqual(cA());
    expect(cA({ closedWorkshopIds: ["w1"] })).not.toEqual(cA());
  });

  it("une victoire Double point sur atelier fermé est ignorée", () => {
    const dbl = row(
      R.versus,
      "w1",
      [
        { teamId: "t1", score: 3, card: "double_point" },
        { teamId: "t2", score: 0 },
      ],
      { round: 1 },
    );
    const rows = computeStandings(input({ results: [dbl], closedWorkshopIds: ["w1"] })).cA;
    expect(byId(rows, "t1").points).toBe(0);
  });

  it("le repos reste acquis (équipe prévue sur l'atelier fermé non au repos)", () => {
    const rows = computeStandings(input({ closedWorkshopIds: ["w3"], now: new Date("2026-06-20T09:15:00+02:00") })).cB;
    expect(byId(rows, "t9").points).toBe(4);
  });

  it("la rencontre de rupture d'un atelier fermé est aussi ignorée", () => {
    const rup = row(
      R.versus,
      "wr",
      [
        { teamId: "t1", score: 1 },
        { teamId: "t4", score: 0 },
      ],
      { phase: "rupture", round: null, breakIndex: 0 },
    );
    const rows = computeStandings(input({ results: [rup], closedWorkshopIds: ["wr"] })).cA;
    expect(byId(rows, "t1").played).toBe(0);
  });
});

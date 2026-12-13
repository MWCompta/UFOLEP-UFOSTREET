import { describe, expect, it } from "vitest";
import { UFOSTREET_DEFAULT_RULES as R } from "@/domain/scoring/rules";
import { computeMatchPoints, validateEntries, type TeamEntry } from "@/domain/scoring/match-points";

const opts = { forfeitPoints: 0, forfeitScore: 3 };
const pts = (r: ReturnType<typeof computeMatchPoints>) => r.map((x) => x.points);

describe("computeMatchPoints : versus", () => {
  it("7-5 : victoire 4, défaite 2, buts renseignés", () => {
    const r = computeMatchPoints(
      R.versus,
      [
        { teamId: "a", score: 7 },
        { teamId: "b", score: 5 },
      ],
      opts,
    );
    expect(r).toEqual([
      { teamId: "a", points: 4, outcome: "win", goalsFor: 7, goalsAgainst: 5, forfeit: false },
      { teamId: "b", points: 2, outcome: "loss", goalsFor: 5, goalsAgainst: 7, forfeit: false },
    ]);
  });
  it("5-5 : nul", () => {
    const r = computeMatchPoints(
      R.versus,
      [
        { teamId: "a", score: 5 },
        { teamId: "b", score: 5 },
      ],
      opts,
    );
    expect(pts(r)).toEqual([2, 2]);
    expect(r.map((x) => x.outcome)).toEqual(["draw", "draw"]);
  });
  it("5-5 avec tieCountsAsWin : deux victoires", () => {
    const rule = { ...R.versus, tieCountsAsWin: true } as typeof R.versus;
    const r = computeMatchPoints(
      rule,
      [
        { teamId: "a", score: 5 },
        { teamId: "b", score: 5 },
      ],
      opts,
    );
    expect(pts(r)).toEqual([4, 4]);
    expect(r.map((x) => x.outcome)).toEqual(["win", "win"]);
  });
  it("forfait de B : A gagne 3-0, B forfaitPoints", () => {
    const r = computeMatchPoints(R.versus, [{ teamId: "a" }, { teamId: "b", forfeit: true }], opts);
    expect(r[0]).toMatchObject({ points: 4, outcome: "win", goalsFor: 3, goalsAgainst: 0, forfeit: false });
    expect(r[1]).toMatchObject({ points: 0, outcome: "loss", forfeit: true });
  });
  it("forfaitScore et forfeitPoints réglables", () => {
    const r = computeMatchPoints(R.versus, [{ teamId: "a", forfeit: true }, { teamId: "b" }], {
      forfeitPoints: 1,
      forfeitScore: 5,
    });
    expect(r[0].points).toBe(1);
    expect(r[1]).toMatchObject({ points: 4, goalsFor: 5, goalsAgainst: 0 });
  });
  it("double forfait", () => {
    const r = computeMatchPoints(
      R.versus,
      [
        { teamId: "a", forfeit: true },
        { teamId: "b", forfeit: true },
      ],
      { forfeitPoints: 1, forfeitScore: 3 },
    );
    expect(r).toEqual([
      { teamId: "a", points: 1, outcome: "loss", goalsFor: null, goalsAgainst: null, forfeit: true },
      { teamId: "b", points: 1, outcome: "loss", goalsFor: null, goalsAgainst: null, forfeit: true },
    ]);
  });
  it("Double point : x2 pour le gagnant, sans effet pour le perdant", () => {
    const winner = computeMatchPoints(
      R.versus,
      [
        { teamId: "a", score: 7, card: "double_point" },
        { teamId: "b", score: 5 },
      ],
      opts,
    );
    expect(pts(winner)).toEqual([8, 2]);
    const loser = computeMatchPoints(
      R.versus,
      [
        { teamId: "a", score: 7 },
        { teamId: "b", score: 5, card: "double_point" },
      ],
      opts,
    );
    expect(pts(loser)).toEqual([4, 2]);
  });
  it("cheh et coach_duel sans effet", () => {
    const r = computeMatchPoints(
      R.versus,
      [
        { teamId: "a", score: 7, card: "cheh" },
        { teamId: "b", score: 5, card: "coach_duel" },
      ],
      opts,
    );
    expect(pts(r)).toEqual([4, 2]);
  });
});

describe("computeMatchPoints : autres barèmes", () => {
  it("cooperation", () => {
    const r = computeMatchPoints(
      R.cooperation,
      [
        { teamId: "a", success: true },
        { teamId: "b", success: false },
      ],
      opts,
    );
    expect(pts(r)).toEqual([4, 2]);
    expect(r.map((x) => x.outcome)).toEqual(["win", "loss"]);
    expect(r[0].goalsFor).toBeNull();
  });
  it("contract", () => {
    const r = computeMatchPoints(
      R.contract,
      [
        { teamId: "a", success: true },
        { teamId: "b", success: false },
      ],
      opts,
    );
    expect(pts(r)).toEqual([6, 0]);
  });
  it("ranking [1,2,3] et place 4", () => {
    const r = computeMatchPoints(
      R.ranking,
      [1, 2, 3, 4].map((place, i) => ({ teamId: `t${i}`, place })),
      opts,
    );
    expect(pts(r)).toEqual([6, 4, 3, 2]);
    expect(r[0].outcome).toBe("win");
  });
  it("ranking ex æquo [1,1,3]", () => {
    const r = computeMatchPoints(
      R.ranking,
      [1, 1, 3].map((place, i) => ({ teamId: `t${i}`, place })),
      opts,
    );
    expect(pts(r)).toEqual([6, 6, 3]);
    expect(r.map((x) => x.outcome)).toEqual(["win", "win", "none"]);
  });
  it("ranking : trio avec C forfait", () => {
    const r = computeMatchPoints(
      R.ranking,
      [
        { teamId: "a", place: 1 },
        { teamId: "b", place: 2 },
        { teamId: "c", forfeit: true },
      ],
      { forfeitPoints: 1, forfeitScore: 3 },
    );
    expect(pts(r)).toEqual([6, 4, 1]);
    expect(r[2]).toMatchObject({ outcome: "loss", forfeit: true });
  });
  it("winners : A coché sur un trio", () => {
    const r = computeMatchPoints(
      R.winners,
      [{ teamId: "a", winner: true }, { teamId: "b" }, { teamId: "c", winner: false }],
      opts,
    );
    expect(pts(r)).toEqual([3, 0, 0]);
    expect(r.map((x) => x.outcome)).toEqual(["win", "none", "none"]);
  });
  it("cooperation avec forfait : l'autre équipe saisie normalement", () => {
    const r = computeMatchPoints(
      R.cooperation,
      [
        { teamId: "a", success: true },
        { teamId: "b", forfeit: true },
      ],
      opts,
    );
    expect(pts(r)).toEqual([4, 0]);
  });
});

describe("validateEntries", () => {
  it("versus sans score", () => {
    expect(validateEntries(R.versus, [{ teamId: "a", score: 1 }, { teamId: "b" }])).toBe("RESULT_INCOMPLETE");
  });
  it("versus score négatif ou décimal", () => {
    expect(
      validateEntries(R.versus, [
        { teamId: "a", score: -1 },
        { teamId: "b", score: 2 },
      ]),
    ).toBe("RESULT_INVALID");
    expect(
      validateEntries(R.versus, [
        { teamId: "a", score: 1.5 },
        { teamId: "b", score: 2 },
      ]),
    ).toBe("RESULT_INVALID");
  });
  it("versus à 3 équipes", () => {
    const e: TeamEntry[] = ["a", "b", "c"].map((teamId) => ({ teamId, score: 1 }));
    expect(validateEntries(R.versus, e)).toBe("RESULT_INVALID");
  });
  it("versus valide, y compris forfait sans score", () => {
    expect(
      validateEntries(R.versus, [
        { teamId: "a", score: 1 },
        { teamId: "b", score: 2 },
      ]),
    ).toBeNull();
    expect(validateEntries(R.versus, [{ teamId: "a" }, { teamId: "b", forfeit: true }])).toBeNull();
  });
  it("ranking : place 0 invalide, absente incomplète", () => {
    expect(
      validateEntries(R.ranking, [
        { teamId: "a", place: 0 },
        { teamId: "b", place: 1 },
      ]),
    ).toBe("RESULT_INVALID");
    expect(validateEntries(R.ranking, [{ teamId: "a", place: 1 }, { teamId: "b" }])).toBe("RESULT_INCOMPLETE");
    expect(
      validateEntries(R.ranking, [
        { teamId: "a", place: 1 },
        { teamId: "b", place: 1 },
        { teamId: "c", place: 3 },
      ]),
    ).toBeNull();
  });
  it("cooperation sans réponse", () => {
    expect(validateEntries(R.cooperation, [{ teamId: "a", success: true }, { teamId: "b" }])).toBe("RESULT_INCOMPLETE");
  });
  it("winners : aucun coché accepté ; équipes en double refusées", () => {
    expect(validateEntries(R.winners, [{ teamId: "a" }, { teamId: "b" }])).toBeNull();
    expect(validateEntries(R.winners, [{ teamId: "a" }, { teamId: "a" }])).toBe("RESULT_INVALID");
  });
});

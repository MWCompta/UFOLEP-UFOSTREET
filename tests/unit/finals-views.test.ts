import { describe, expect, it } from "vitest";
import { buildBracket, type Source } from "@/domain/finals/bracket";
import type { StandingRow } from "@/domain/ranking/standings";
import { publicFinalsSchema, type PublicFinalPeriod, type PublicFinalsCategory } from "@/lib/finals/schemas";
import {
  bracketView,
  categoryFinalStandings,
  finalsState,
  placeLabel,
  poolMatchPoints,
  qualificationUnits,
} from "@/lib/finals/views";
import { categoryTags } from "@/lib/results/standings-tables";

const period = (idx: number, p: Partial<PublicFinalPeriod> = {}): PublicFinalPeriod => ({
  idx,
  label: "Foot à 5",
  workshopId: null,
  minutes: 6,
  mode: "score",
  extra: false,
  scoreA: null,
  scoreB: null,
  winnerSide: null,
  launchedAt: null,
  entered: false,
  ...p,
});
const played = (idx: number, a: number, b: number) => period(idx, { scoreA: a, scoreB: b, entered: true });

type Played = { scores: [number, number][]; launched?: boolean };

/** Demi-finales + petite finale + finale, 4 équipes t1..t4 (t1 = tête de série 1). `plays` par index de rencontre. */
function semis(plays: Record<number, Played> = {}, prelimRanks = [1, 2, 3, 4]): PublicFinalsCategory {
  const { matches } = buildBracket("semis", 4, { thirdPlace: true, placementMatches: false });
  const seedTeam = (s: Source) => (s.kind === "seed" ? `t${s.seed}` : null);
  const winners = new Map<number, string>();
  const losers = new Map<number, string>();
  const out = matches.map((m) => {
    const resolve = (s: Source) =>
      s.kind === "seed" ? seedTeam(s) : ((s.kind === "winner" ? winners : losers).get(s.match) ?? null);
    const [teamA, teamB] = [resolve(m.a), resolve(m.b)];
    const play = plays[m.index];
    const periods = [0, 1].map((i) => {
      const sc = play?.scores[i];
      return sc ? { ...played(i, sc[0], sc[1]), launchedAt: "2026-12-23T10:00:00Z" } : period(i);
    });
    if (play?.launched && !play.scores.length) periods[0] = { ...periods[0], launchedAt: "2026-12-23T10:00:00Z" };
    const total = play?.scores.reduce<[number, number]>((t, s) => [t[0] + s[0], t[1] + s[1]], [0, 0]);
    const done = !!play && play.scores.length === 2 && teamA !== null && teamB !== null;
    // Le mieux classé gagne l'égalité (le test n'en use pas).
    const winner = done ? (total![0] >= total![1] ? teamA : teamB) : null;
    if (winner) {
      winners.set(m.index, winner);
      losers.set(m.index, winner === teamA ? teamB! : teamA!);
    }
    return {
      id: `m${m.index}`,
      idx: m.index,
      round: m.round,
      stage: m.stage,
      label: m.label,
      teamA,
      teamB,
      sourceA: m.a,
      sourceB: m.b,
      places: m.places,
      winner,
      decidedBy: done ? ("score" as const) : null,
      forfeitTeam: null,
      shootoutA: null,
      shootoutB: null,
      done,
      periods,
    };
  });
  return {
    categoryId: "c1",
    unitId: "c1",
    label: "11-14 ans",
    seeds: [1, 2, 3, 4].map((s) => ({ seed: s, teamId: `t${s}`, prelimRank: prelimRanks[s - 1], categoryId: "c1" })),
    matches: out,
  };
}

const ctx = { seeding: "ranking" as const, versus: { win: 4, draw: 2, loss: 2, tieCountsAsWin: false } };

const prelim = (ids: string[]): StandingRow[] =>
  ids.map((teamId, i) => ({ teamId, rank: i + 1, points: 10 - i, bonus: 0 }) as unknown as StandingRow);

describe("publicFinalsSchema", () => {
  it("accepte la forme de public_finals", () => {
    expect(publicFinalsSchema.safeParse({ ...ctx, categories: [semis()] }).success).toBe(true);
  });
  it("groupes de plusieurs catégories : lus, vides par défaut", () => {
    expect(publicFinalsSchema.parse({ ...ctx, categories: [] }).groups).toEqual([]);
    const groups = [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: true }];
    expect(publicFinalsSchema.parse({ ...ctx, groups, categories: [] }).groups).toEqual(groups);
  });
  it("refuse une forme illisible", () => {
    expect(publicFinalsSchema.safeParse({ categories: [semis()] }).success).toBe(false); // seeding et versus requis
    expect(publicFinalsSchema.safeParse({ ...ctx, categories: [{ categoryId: "c" }] }).success).toBe(false);
  });
});

describe("bracketView", () => {
  it("regroupe par tour avec libellés et provenance « préliminaire »", () => {
    const { rounds } = bracketView(semis(), ctx);
    expect(rounds.map((r) => r.label)).toEqual(["Demi-finales", "Finale / Petite finale"]);
    const [semi1, semi2] = rounds[0].matches;
    expect(semi1.label).toBe("Demi-finale 1");
    expect([semi1.sourceLabelA, semi1.sourceLabelB]).toEqual(["1er préliminaire", "4e préliminaire"]);
    expect([semi2.sourceLabelA, semi2.sourceLabelB]).toEqual(["2e préliminaire", "3e préliminaire"]);
    const final = rounds[1].matches.find((m) => m.label === "Finale")!;
    expect([final.sourceLabelA, final.sourceLabelB]).toEqual(["Vainqueur Demi-finale 1", "Vainqueur Demi-finale 2"]);
    const third = rounds[1].matches.find((m) => m.label === "Petite finale")!;
    expect(third.sourceLabelA).toBe("Perdant Demi-finale 1");
  });

  it("sous tirage au sort : « Tête de série N », jamais le rang préliminaire", () => {
    const cat = semis({}, [3, 1, 4, 2]);
    const [semi1] = bracketView(cat, { ...ctx, seeding: "draw" }).rounds[0].matches;
    expect([semi1.sourceLabelA, semi1.sourceLabelB]).toEqual(["Tête de série 1", "Tête de série 4"]);
    // Par classement, le rang préliminaire de la tête de série est lu dans `seeds`.
    const [r1] = bracketView(cat, ctx).rounds[0].matches;
    expect([r1.sourceLabelA, r1.sourceLabelB]).toEqual(["3e préliminaire", "2e préliminaire"]);
  });

  it("score cumulé des périodes, points au vainqueur compris", () => {
    const cat = semis({ 0: { scores: [[3, 1], [2, 2]] } });
    const card = bracketView(cat, ctx).rounds[0].matches[0];
    expect(card.score).toEqual({ a: 5, b: 3 });
    expect(card.done).toBe(true);
    expect(card.winner).toBe("t1");
    const wp = structuredClone(cat);
    wp.matches[0].periods = [
      period(0, { mode: "winner_point", winnerSide: "a", entered: true }),
      period(1, { mode: "winner_point", winnerSide: "b", entered: true }),
      period(2, { mode: "winner_point", winnerSide: "b", entered: true }),
    ];
    expect(bracketView(wp, ctx).rounds[0].matches[0].score).toEqual({ a: 1, b: 2 });
  });

  it("live : période lancée et rencontre non terminée seulement", () => {
    const cat = semis({ 0: { scores: [[1, 0]] }, 1: { scores: [[1, 0], [0, 1]] } });
    const semis12 = bracketView(cat, ctx).rounds[0].matches;
    expect(semis12[0].live).toBe(true); // période 0 lancée, rencontre non terminée
    expect(semis12[1].live).toBe(false); // terminée
    const fresh = bracketView(semis(), ctx).rounds[0].matches;
    expect(fresh.every((m) => !m.live)).toBe(true); // rien lancé
  });

  it("tirs au but et forfait exposés", () => {
    const cat = semis();
    cat.matches[0] = { ...cat.matches[0], shootoutA: 4, shootoutB: 3, forfeitTeam: "t4" };
    const card = bracketView(cat, ctx).rounds[0].matches[0];
    expect(card.shootout).toEqual({ a: 4, b: 3 });
    expect(card.forfeitTeam).toBe("t4");
  });
});

describe("finalsState et categoryFinalStandings", () => {
  const order = ["t1", "t2", "t3", "t4", "t5"];
  const full = {
    0: { scores: [[2, 0], [1, 0]] }, // t1 bat t4
    1: { scores: [[0, 1], [0, 1]] }, // t3 bat t2
    2: { scores: [[1, 0], [1, 0]] }, // petite finale : perdants t4 / t2 -> t4 gagne
    3: { scores: [[1, 0], [0, 0]] }, // finale t1 / t3
  } satisfies Record<number, Played>;

  it("sans tableau : préliminaire", () => {
    expect(finalsState(undefined)).toBe("none");
    const rows = categoryFinalStandings(prelim(order), undefined, ctx);
    expect(rows.map((r) => `${r.teamId}:${r.finalPlace}`)).toEqual(["t1:1", "t2:2", "t3:3", "t4:4", "t5:5"]);
  });

  it("en cours : préliminaire", () => {
    const cat = semis({ 0: full[0] });
    expect(finalsState(cat)).toBe("in_progress");
    const rows = categoryFinalStandings(prelim(order), cat, ctx);
    expect(rows.map((r) => r.teamId)).toEqual(order);
  });

  it("terminé : places de la phase finale, puis les non qualifiés", () => {
    const cat = semis(full);
    expect(finalsState(cat)).toBe("done");
    const rows = categoryFinalStandings(prelim(order), cat, ctx);
    expect(rows.map((r) => `${r.teamId}:${r.finalPlace}`)).toEqual(["t1:1", "t3:2", "t4:3", "t2:4", "t5:5"]);
    expect(rows.every((r) => !r.tied)).toBe(true);
  });
});

describe("categoryFinalStandings : poule finale sous tirage au sort", () => {
  it("égalité parfaite : le rang préliminaire (pas le numéro de tête de série) départage", () => {
    const pm = (idx: number, a: string, b: string): PublicFinalsCategory["matches"][number] => ({
      id: `p${idx}`,
      idx,
      round: 1,
      stage: "pool",
      label: `Poule — ronde ${idx + 1}`,
      teamA: a,
      teamB: b,
      sourceA: { kind: "seed", seed: Number(a.slice(1)) },
      sourceB: { kind: "seed", seed: Number(b.slice(1)) },
      places: null,
      winner: null,
      decidedBy: "score",
      forfeitTeam: null,
      shootoutA: null,
      shootoutB: null,
      done: true,
      periods: [{ ...period(0, { scoreA: 1, scoreB: 1, entered: true }) }],
    });
    const cat: PublicFinalsCategory = {
      categoryId: "c1",
      unitId: "c1",
      label: "11-14 ans",
      // Tirage : la tête de série 1 est la 3e du préliminaire.
      seeds: [
        { seed: 1, teamId: "t1", prelimRank: 3, categoryId: "c1" },
        { seed: 2, teamId: "t2", prelimRank: 1, categoryId: "c1" },
        { seed: 3, teamId: "t3", prelimRank: 2, categoryId: "c1" },
      ],
      matches: [pm(0, "t1", "t2"), pm(1, "t1", "t3"), pm(2, "t2", "t3")],
    };
    const rows = categoryFinalStandings(prelim(["t2", "t3", "t1"]), cat, ctx);
    expect(rows.map((r) => r.teamId)).toEqual(["t2", "t3", "t1"]);
  });
});

describe("poolMatchPoints : points d'une rencontre de poule finale", () => {
  // Barème où la défaite rapporte des points : le forfait, lui, n'en rapporte aucun.
  const versus = { win: 3, draw: 2, loss: 1, tieCountsAsWin: false };
  const m = (r: Partial<PublicFinalsCategory["matches"][number]>): PublicFinalsCategory["matches"][number] => ({
    id: "p0",
    idx: 0,
    round: 1,
    stage: "pool",
    label: "Poule — ronde 1",
    teamA: "t1",
    teamB: "t2",
    sourceA: { kind: "seed", seed: 1 },
    sourceB: { kind: "seed", seed: 2 },
    places: null,
    winner: null,
    decidedBy: "score",
    forfeitTeam: null,
    shootoutA: null,
    shootoutB: null,
    done: true,
    periods: [period(0, { scoreA: 1, scoreB: 0, entered: true })],
    ...r,
  });

  it("victoire, défaite et nul au barème", () => {
    expect(poolMatchPoints(m({ winner: "t1" }), versus)).toEqual({ a: 3, b: 1 });
    expect(poolMatchPoints(m({ winner: "t2" }), versus)).toEqual({ a: 1, b: 3 });
    expect(poolMatchPoints(m({ winner: null }), versus)).toEqual({ a: 2, b: 2 });
  });

  it("forfait : 0 pour l'équipe forfait (pas la défaite), victoire pour l'adversaire", () => {
    expect(poolMatchPoints(m({ winner: "t2", decidedBy: "forfeit", forfeitTeam: "t1" }), versus)).toEqual({ a: 0, b: 3 });
    expect(poolMatchPoints(m({ winner: "t1", decidedBy: "forfeit", forfeitTeam: "t2" }), versus)).toEqual({ a: 3, b: 0 });
  });

  it("double forfait : 0 pour les deux (la mieux classée avance seulement dans le tableau)", () => {
    expect(poolMatchPoints(m({ winner: "t1", decidedBy: "forfeit", forfeitTeam: null }), versus)).toEqual({ a: 0, b: 0 });
  });

  it("égalité comptée comme victoire (tieCountsAsWin)", () => {
    expect(poolMatchPoints(m({ winner: null }), { ...versus, tieCountsAsWin: true })).toEqual({ a: 3, b: 3 });
  });

  it("classement de la poule au barème du tournoi (3/1/0, égalité comptée ou non comme victoire)", () => {
    const pm = (idx: number, a: string, b: string, winner: string | null) =>
      m({
        id: `p${idx}`,
        idx,
        round: idx + 1,
        teamA: a,
        teamB: b,
        sourceA: { kind: "seed", seed: Number(a.slice(1)) },
        sourceB: { kind: "seed", seed: Number(b.slice(1)) },
        winner,
      });
    const cat: PublicFinalsCategory = {
      categoryId: "c1",
      unitId: "c1",
      label: "11-14 ans",
      seeds: ["t1", "t2", "t3", "t4"].map((teamId, i) => ({ seed: i + 1, teamId, prelimRank: i + 1, categoryId: "c1" })),
      matches: [
        pm(0, "t1", "t2", null),
        pm(1, "t1", "t3", null),
        pm(2, "t1", "t4", null),
        pm(3, "t2", "t3", "t2"),
        pm(4, "t2", "t4", "t4"),
        pm(5, "t3", "t4", "t3"),
      ],
    };
    const order = (tieCountsAsWin: boolean) =>
      categoryFinalStandings(prelim(["t1", "t2", "t3", "t4"]), cat, {
        versus: { win: 3, draw: 1, loss: 0, tieCountsAsWin },
      }).map((r) => r.teamId);
    // Nul à 1 point : t1 3, t2 4, t3 4, t4 4.
    expect(order(false)).toEqual(["t2", "t3", "t4", "t1"]);
    // Nul = victoire : t1 9, t2 6, t3 6, t4 6.
    expect(order(true)).toEqual(["t1", "t2", "t3", "t4"]);
  });

  it("classement de la poule : le forfait pèse 0 point", () => {
    // t1 forfait contre t2, puis bat t3 ; t3 bat t2. Barème défaite = 2 : avec la défaite au
    // forfait, t1 aurait 5 points comme t2 et t3 et passerait devant au rang préliminaire.
    const pm = (idx: number, a: string, b: string, r: Partial<PublicFinalsCategory["matches"][number]>) =>
      m({
        id: `p${idx}`,
        idx,
        round: idx + 1,
        teamA: a,
        teamB: b,
        sourceA: { kind: "seed", seed: Number(a.slice(1)) },
        sourceB: { kind: "seed", seed: Number(b.slice(1)) },
        ...r,
      });
    const cat: PublicFinalsCategory = {
      categoryId: "c1",
      unitId: "c1",
      label: "11-14 ans",
      seeds: ["t1", "t2", "t3"].map((teamId, i) => ({ seed: i + 1, teamId, prelimRank: i + 1, categoryId: "c1" })),
      matches: [
        pm(0, "t1", "t2", { winner: "t2", decidedBy: "forfeit", forfeitTeam: "t1", periods: [period(0)] }),
        pm(1, "t1", "t3", { winner: "t1" }),
        pm(2, "t2", "t3", { winner: "t3", periods: [period(0, { scoreA: 0, scoreB: 1, entered: true })] }),
      ],
    };
    const rows = categoryFinalStandings(prelim(["t1", "t2", "t3"]), cat, {
      versus: { win: 3, draw: 2, loss: 2, tieCountsAsWin: false },
    });
    // t1 : 0 + 3 = 3 ; t2 : 3 + 2 = 5 ; t3 : 2 + 3 = 5.
    expect(rows.map((r) => r.teamId)).toEqual(["t2", "t3", "t1"]);
  });
});

describe("placeLabel", () => {
  it("formate les places finales", () => {
    expect(placeLabel(1, false)).toBe("1er");
    expect(placeLabel(2, false)).toBe("2e");
    expect(placeLabel(3, true)).toBe("3e ex æquo");
    expect(placeLabel(1, true)).toBe("1er ex æquo");
    expect(placeLabel(11, false)).toBe("11e");
  });
});

describe("phase finale par unité de qualification", () => {
  const categories = [
    { id: "mixte", label: "Mixte" },
    { id: "feminine", label: "Féminine" },
    { id: "u15", label: "U15" },
  ];
  const tags = categoryTags(categories.map((c) => ({ ...c, groupId: c.id === "u15" ? "u15" : "g" })));
  /** Tableau du groupe g (Mixte + Féminine) : t1, t3 Mixte ; t2, t4 Féminine. */
  const groupUnit = (): PublicFinalsCategory => {
    const c = semis();
    return {
      ...c,
      categoryId: "g",
      unitId: "g",
      label: "Mixte + Féminine",
      seeds: c.seeds.map((s) => ({ ...s, categoryId: s.seed % 2 ? "mixte" : "feminine" })),
    };
  };

  it("unité groupe : chaque équipe porte le badge de sa catégorie", () => {
    const finals = { ...ctx, groups: [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: true }] };
    const [semi1, semi2] = bracketView(groupUnit(), finals, tags).rounds[0].matches;
    expect([semi1.categoryA, semi1.categoryB]).toEqual([
      { label: "Mixte", colorIndex: 0 },
      { label: "Féminine", colorIndex: 1 },
    ]);
    expect([semi2.categoryA, semi2.categoryB]).toEqual([
      { label: "Féminine", colorIndex: 1 },
      { label: "Mixte", colorIndex: 0 },
    ]);
    // Finale : équipes pas encore connues, aucun badge.
    const final = bracketView(groupUnit(), finals, tags).rounds[1].matches.find((m) => m.label === "Finale")!;
    expect([final.categoryA, final.categoryB]).toEqual([null, null]);
  });

  it("unité catégorie (seule ou groupe en première phase) : cartes identiques à aujourd'hui, sans badge", () => {
    const finals = { ...ctx, groups: [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: false }] };
    expect(bracketView(semis(), finals, tags)).toEqual(bracketView(semis(), ctx));
    expect(Object.keys(bracketView(semis(), ctx).rounds[0].matches[0])).not.toContain("categoryA");
  });

  it("unités : le groupe fusionné jusqu'à la fin, sinon chaque catégorie", () => {
    const merged = [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: true }];
    expect(qualificationUnits(categories, merged)).toEqual([
      { id: "g", label: "Mixte + Féminine", groupId: "g", isGroup: true, categoryIds: ["mixte", "feminine"] },
      { id: "u15", label: "U15", groupId: "u15", isGroup: false, categoryIds: ["u15"] },
    ]);
    const firstPhase = [{ ...merged[0], finalsMerged: false }];
    expect(qualificationUnits(categories, firstPhase).map((u) => [u.id, u.label, u.groupId, u.isGroup])).toEqual([
      ["mixte", "Mixte", "g", false],
      ["feminine", "Féminine", "g", false],
      ["u15", "U15", "u15", false],
    ]);
  });
});

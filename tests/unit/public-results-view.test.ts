import { describe, expect, it } from "vitest";
import type { Closure, ClosureMatch, ClosureRow, ClosureUnit } from "@/lib/closure/results";
import { publicResultsView } from "@/lib/closure/public-view";

const categories = [
  { id: "mixte", label: "Mixte" },
  { id: "fem", label: "Féminine" },
  { id: "u13", label: "U13" },
];

const row = (rank: number, name: string, categoryId: string, extra: Partial<ClosureRow> = {}): ClosureRow => ({
  rank,
  teamId: `t-${name}`,
  number: rank,
  name,
  categoryId,
  points: 10 - rank,
  bonus: 0,
  played: 3,
  wins: 3 - rank,
  draws: 0,
  losses: rank,
  goalDiff: 2 - rank,
  goalsFor: 5,
  forfeit: false,
  ...extra,
});

const unit = (id: string, categoryIds: string[], complete: boolean, rows: ClosureRow[]): ClosureUnit => ({
  id,
  label: categoryIds.map((c) => categories.find((x) => x.id === c)?.label).join(" + "),
  categoryIds,
  complete,
  gaps: { missingMatches: complete ? 0 : 2, finals: "none" },
  podium: rows
    .filter((r) => r.rank <= 3)
    .map((r) => ({
      teamId: r.teamId,
      categoryId: r.categoryId,
      number: r.number,
      name: r.name,
      place: r.rank,
      label: `${r.rank}e`,
      points: r.points,
    })),
  finalRows: rows,
});

const match = (m: Partial<ClosureMatch>): ClosureMatch => ({
  phase: "preliminary",
  round: 1,
  workshop: "Atelier A",
  group: "Mixte + Féminine",
  label: null,
  teams: [
    { name: "Lynx", score: 3, forfeit: false },
    { name: "Ours", score: 1, forfeit: false },
  ],
  winner: 0,
  decidedBy: null,
  ...m,
});

const closure = (): Closure => ({
  units: [
    unit("grp", ["mixte", "fem"], true, [row(1, "Lynx", "mixte"), row(2, "Ours", "fem")]),
    unit("u13", ["u13"], false, []),
  ],
  proposals: [],
  matches: [
    match({}),
    match({ round: 2 }),
    match({ round: null, label: "Rupture", workshop: null }),
    match({ phase: "final", round: 1, label: "Finale", group: "Mixte + Féminine", decidedBy: "prelim" }),
  ],
});

describe("publicResultsView", () => {
  it("unité incomplète : présente dans incompleteIds et marquée", () => {
    const v = publicResultsView(closure(), [], categories);
    expect(v.incompleteIds).toEqual(["u13"]);
    expect(v.podiums.map((p) => [p.unitId, p.incomplete])).toEqual([
      ["grp", false],
      ["u13", true],
    ]);
    expect(v.tabs.final.find((t) => t.unitId === "u13")).toMatchObject({ incomplete: true, rows: [] });
  });

  it("tournoi sans aucun résultat : toutes les unités incomplètes, rien d'affiché à tort", () => {
    const empty: Closure = {
      units: [unit("mixte", ["mixte"], false, []), unit("fem", ["fem"], false, [])],
      proposals: [],
      matches: [],
    };
    const v = publicResultsView(empty, [], categories);
    expect(v.incompleteIds).toEqual(["mixte", "fem"]);
    expect(v.podiums.every((p) => p.rows.length === 0)).toBe(true);
    expect(v.tabs.scores).toEqual([]);
    expect(v.qualified).toEqual([]);
  });

  it("qualifiées dans l'ordre des catégories, catégorie inconnue ignorée", () => {
    const v = publicResultsView(
      closure(),
      [
        { categoryId: "u13", teamName: "Aigles" },
        { categoryId: "autre", teamName: "Fantômes" },
        { categoryId: "mixte", teamName: "Lynx" },
      ],
      categories,
    );
    expect(v.qualified).toEqual([
      { categoryId: "mixte", categoryLabel: "Mixte", teamName: "Lynx" },
      { categoryId: "u13", categoryLabel: "U13", teamName: "Aigles" },
    ]);
  });

  it("aucune donnée de joueur·se : clés autorisées seulement, champs inconnus non recopiés", () => {
    const c = closure();
    const leaky = {
      ...c.units[0].finalRows[0],
      players: [{ firstName: "Léa", birthDate: "2012-01-01" }],
    } as ClosureRow;
    c.units[0].finalRows[0] = leaky;
    (c.units[0].podium[0] as unknown as Record<string, unknown>).email = "lea@example.org";
    (c.matches[0].teams[0] as unknown as Record<string, unknown>).players = ["Léa"];
    const v = publicResultsView(c, [{ categoryId: "mixte", teamName: "Lynx" }], categories);

    const allowed = new Set([
      // vue
      "podiums", "tabs", "final", "scores", "qualified", "incompleteIds",
      // unités
      "unitId", "label", "incomplete", "rows", "title", "matches",
      // équipes : identifiant (badges et trophées du classement), nom, numéro, catégorie (badge)
      "teamId", "name", "number", "category", "colorIndex", "categoryId", "categoryLabel", "teamName",
      // places, points, scores
      "place", "placeLabel", "points", "bonus", "played", "wins", "draws", "losses", "goalDiff", "forfeit",
      "teams", "score", "winner", "workshop", "group", "note",
    ]);
    const keys = new Set<string>();
    const walk = (x: unknown) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") {
        for (const [k, val] of Object.entries(x)) {
          keys.add(k);
          walk(val);
        }
      }
    };
    walk(v);
    expect([...keys].filter((k) => !allowed.has(k))).toEqual([]);
    expect(JSON.stringify(v)).not.toMatch(/Léa|lea@example|2012-01-01/);
  });

  it("classement final : place de la phase finale, sinon rang ; badge de catégorie dans un groupe", () => {
    const c = closure();
    c.units[0].finalRows = [
      row(2, "Lynx", "mixte", { finalPlace: 1 }),
      row(1, "Ours", "fem", { finalPlace: 3, tied: true }),
    ];
    const v = publicResultsView(c, [], categories);
    const grp = v.tabs.final[0];
    expect(grp.final).toBe(true);
    expect(grp.rows.map((r) => [r.place, r.name, r.category])).toEqual([
      ["1er", "Lynx", { label: "Mixte", colorIndex: 0 }],
      ["3e ex æquo", "Ours", { label: "Féminine", colorIndex: 1 }],
    ]);
    expect(v.podiums[0].rows[1].category).toEqual({ label: "Féminine", colorIndex: 1 });
  });

  it("tous les scores : tour par tour, ruptures, puis phase finale", () => {
    const v = publicResultsView(closure(), [], categories);
    expect(v.tabs.scores.map((s) => [s.title, s.matches.length])).toEqual([
      ["Tour 1", 1],
      ["Tour 2", 1],
      ["Rupture", 1],
      ["Phase finale", 1],
    ]);
    const final = v.tabs.scores[3].matches[0];
    expect(final).toMatchObject({ label: "Finale", note: "Décidée au classement préliminaire" });
    expect(final.teams.map((t) => t.winner)).toEqual([true, false]);
  });
});

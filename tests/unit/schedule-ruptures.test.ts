import { describe, expect, it } from "vitest";
import {
  buildRuptureMatches,
  defaultRuptureFormat,
  passagesOverrun,
} from "@/domain/schedule/ruptures";
import type { ScheduleBreak, TeamRef } from "@/domain/schedule/types";

function team(id: string, categoryId: string): TeamRef {
  return { id, number: null, name: id, categoryId, groupId: categoryId, status: "confirmed" };
}

function teams(cat: string, n: number): TeamRef[] {
  return Array.from({ length: n }, (_, i) => team(`${cat}${i + 1}`, cat));
}

function brk(
  format: ScheduleBreak["ruptureFormat"],
  minutes = 30,
): ScheduleBreak {
  return {
    dayIndex: 1,
    afterRound: 4,
    kind: "rupture",
    label: "Rupture",
    minutes,
    workshopId: "ws-rupture",
    ruptureFormat: format,
    sortOrder: 0,
  };
}

const BLOCK_START = "2026-06-20T15:00:00.000Z";

function base(
  format: ScheduleBreak["ruptureFormat"],
  t: TeamRef[],
  cats: string[],
) {
  return {
    breakIndex: 2,
    brk: brk(format),
    blockStart: BLOCK_START,
    teams: t,
    groupIds: cats,
    priorOpponents: [] as [string, string][],
    seed: 7,
  };
}

function ids(m: { teams: { teamId: string }[] }): string[] {
  return m.teams.map((x) => x.teamId);
}

describe("buildRuptureMatches", () => {
  it("together : une rencontre complète par catégorie", () => {
    const t = [...teams("A", 4), ...teams("B", 3)];
    const out = buildRuptureMatches(base("together", t, ["A", "B"]));
    expect(out).toHaveLength(2);
    for (const m of out) {
      expect(m.phase).toBe("rupture");
      expect(m.breakIndex).toBe(2);
      expect(m.workshopId).toBe("ws-rupture");
      expect(m.round).toBeUndefined();
    }
    expect(out[0].groupId).toBe("A");
    expect(ids(out[0]).sort()).toEqual(["A1", "A2", "A3", "A4"]);
    expect(out[0].teams.map((x) => x.position)).toEqual([1, 2, 3, 4]);
    expect(out[1].groupId).toBe("B");
    expect(ids(out[1]).sort()).toEqual(["B1", "B2", "B3"]);
  });

  it("ignore les équipes hors des catégories demandées", () => {
    const t = [...teams("A", 2), ...teams("B", 2)];
    const out = buildRuptureMatches(base("together", t, ["A"]));
    expect(out).toHaveLength(1);
    expect(out[0].groupId).toBe("A");
  });

  it("free : aucune rencontre", () => {
    expect(buildRuptureMatches(base("free", teams("A", 4), ["A"]))).toEqual([]);
  });

  it("duels : 8 équipes, aucune paire interdite évitable n'est rejouée", () => {
    const t = teams("A", 8);
    const prior: [string, string][] = [
      ["A1", "A2"],
      ["A3", "A4"],
      ["A5", "A6"],
      ["A7", "A8"],
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const out = buildRuptureMatches({
        ...base("duels", t, ["A"]),
        priorOpponents: prior,
        seed,
      });
      expect(out).toHaveLength(4);
      for (const m of out) {
        expect(m.teams).toHaveLength(2);
        const [x, y] = ids(m);
        const forbidden = prior.some(
          ([p, q]) => (p === x && q === y) || (p === y && q === x),
        );
        expect(forbidden).toBe(false);
      }
      expect(out.flatMap(ids).sort()).toEqual(t.map((x) => x.id).sort());
    }
  });

  it("duels : 7 équipes → 2 duels et 1 trio, personne oublié ni doublé", () => {
    const t = teams("A", 7);
    const out = buildRuptureMatches(base("duels", t, ["A"]));
    expect(out.map((m) => m.teams.length).sort()).toEqual([2, 2, 3]);
    expect(out.flatMap(ids).sort()).toEqual(t.map((x) => x.id).sort());
    for (const m of out) {
      expect(m.teams.map((x) => x.position)).toEqual(
        m.teams.map((_, i) => i + 1),
      );
    }
  });

  it("duels : repli quand toutes les paires sont interdites", () => {
    const t = teams("A", 4);
    const prior: [string, string][] = [];
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) prior.push([t[i].id, t[j].id]);
    const out = buildRuptureMatches({
      ...base("duels", t, ["A"]),
      priorOpponents: prior,
    });
    expect(out.flatMap(ids).sort()).toEqual(["A1", "A2", "A3", "A4"]);
  });

  it("duels : une équipe seule dans sa catégorie a sa propre rencontre", () => {
    const out = buildRuptureMatches(base("duels", teams("A", 1), ["A"]));
    expect(out).toHaveLength(1);
    expect(out[0].teams).toHaveLength(1);
  });

  it("passages : 6 équipes, bloc de 30 min → un passage toutes les 5 min", () => {
    const out = buildRuptureMatches(base("passages", teams("A", 6), ["A"]));
    expect(out).toHaveLength(1);
    const start = Date.parse(BLOCK_START);
    expect(
      out[0].teams.map((x) => (Date.parse(x.plannedAt!) - start) / 60000),
    ).toEqual([0, 5, 10, 15, 20, 25]);
    expect(out[0].teams.map((x) => x.position)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(ids(out[0]).sort()).toEqual(teams("A", 6).map((x) => x.id));
  });

  it("passages : ordre stable pour une graine, variable selon la graine", () => {
    const t = teams("A", 6);
    const a = buildRuptureMatches({ ...base("passages", t, ["A"]), seed: 3 });
    const b = buildRuptureMatches({ ...base("passages", t, ["A"]), seed: 3 });
    expect(ids(a[0])).toEqual(ids(b[0]));
    const orders = new Set(
      Array.from({ length: 10 }, (_, s) =>
        ids(
          buildRuptureMatches({ ...base("passages", t, ["A"]), seed: s })[0],
        ).join(),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });

  it("passages : plusieurs catégories l'une après l'autre ; passageMinutes explicite", () => {
    const t = [...teams("A", 2), ...teams("B", 2)];
    const out = buildRuptureMatches({
      ...base("passages", t, ["A", "B"]),
      passageMinutes: 4,
    });
    const start = Date.parse(BLOCK_START);
    const offs = out.map((m) =>
      m.teams.map((x) => (Date.parse(x.plannedAt!) - start) / 60000),
    );
    expect(out.map((m) => m.groupId)).toEqual(["A", "B"]);
    expect(offs).toEqual([
      [0, 4],
      [8, 12],
    ]);
  });

  it("passages : plusieurs catégories, le pas par défaut tient dans le bloc", () => {
    const t = [...teams("A", 4), ...teams("B", 3)];
    const input = base("passages", t, ["A", "B"]);
    const out = buildRuptureMatches(input);
    const start = Date.parse(BLOCK_START);
    const step = Math.floor(30 / 7);
    const last = Math.max(
      ...out.flatMap((m) => m.teams.map((x) => Date.parse(x.plannedAt!))),
    );
    expect(last + step * 60000).toBeLessThanOrEqual(start + 30 * 60000);
    expect(passagesOverrun(input)).toBe(0);
  });

  it("passages : horaires au format Europe/Paris", () => {
    const out = buildRuptureMatches({
      ...base("passages", teams("A", 2), ["A"]),
      blockStart: "2026-06-20T15:00:00+02:00",
    });
    expect(out[0].teams.map((x) => x.plannedAt)).toEqual([
      "2026-06-20T15:00:00+02:00",
      "2026-06-20T15:15:00+02:00",
    ]);
  });

  it("passages : le plancher d'une minute déborde du bloc et passagesOverrun le signale", () => {
    // 5 équipes pour 3 minutes : pas forcé à 1 minute, 2 minutes de dépassement.
    const input = {
      ...base("passages", teams("A", 5), ["A"]),
      brk: brk("passages", 3),
    };
    expect(passagesOverrun(input)).toBe(2);
    expect(passagesOverrun({ ...input, brk: brk("passages", 30) })).toBe(0);
  });

  it("passages : durée par défaut d'au moins 1 minute", () => {
    // Plancher à 1 minute : 5 équipes dans un bloc de 3 minutes.
    const out = buildRuptureMatches({
      ...base("passages", teams("A", 5), ["A"]),
      brk: brk("passages", 3),
    });
    const start = Date.parse(BLOCK_START);
    expect(
      out[0].teams.map((x) => (Date.parse(x.plannedAt!) - start) / 60000),
    ).toEqual([0, 1, 2, 3, 4]);
  });

  it("duels : nombre impair avec paires interdites, le trio les évite", () => {
    const t = teams("A", 5);
    const prior: [string, string][] = [
      ["A1", "A2"],
      ["A3", "A4"],
      ["A1", "A3"],
      ["A4", "A5"],
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const out = buildRuptureMatches({
        ...base("duels", t, ["A"]),
        priorOpponents: prior,
        seed,
      });
      expect(out.map((m) => m.teams.length).sort()).toEqual([2, 3]);
      for (const m of out) {
        const g = ids(m);
        for (const [p, q] of prior)
          expect(g.includes(p) && g.includes(q)).toBe(false);
      }
    }
  });

  it("duels : budget de recherche épuisé, la partition reste complète", () => {
    const t = teams("A", 31);
    const prior: [string, string][] = [];
    // Toutes les paires interdites : impossible, la recherche épuise son budget.
    for (let i = 0; i < t.length; i++)
      for (let j = i + 1; j < t.length; j++) prior.push([t[i].id, t[j].id]);
    const out = buildRuptureMatches({
      ...base("duels", t, ["A"]),
      priorOpponents: prior,
    });
    expect(out.flatMap(ids).sort()).toEqual(t.map((x) => x.id).sort());
    expect(out.map((m) => m.teams.length).sort()).toEqual(
      [...Array(14).fill(2), 3].sort(),
    );
  });

  it("dédoublonne les catégories demandées", () => {
    const out = buildRuptureMatches(
      base("together", teams("A", 3), ["A", "A"]),
    );
    expect(out).toHaveLength(1);
  });

  it("refuse une entrée invalide", () => {
    const bad = (over: object) => () =>
      buildRuptureMatches({
        ...base("passages", teams("A", 2), ["A"]),
        ...over,
      });
    expect(bad({ blockStart: "pas une date" })).toThrow(
      "RUPTURE_INPUT_INVALID",
    );
    expect(bad({ passageMinutes: 0 })).toThrow("RUPTURE_INPUT_INVALID");
    expect(bad({ passageMinutes: 2.5 })).toThrow("RUPTURE_INPUT_INVALID");
    expect(bad({ passageMinutes: -3 })).toThrow("RUPTURE_INPUT_INVALID");
  });

  it("ne produit rien sans format ni atelier", () => {
    const b = { ...brk(undefined), workshopId: undefined };
    expect(
      buildRuptureMatches({
        ...base("together", teams("A", 2), ["A"]),
        brk: b,
      }),
    ).toEqual([]);
  });
});

describe("defaultRuptureFormat", () => {
  it("renvoie la valeur stockée", () => {
    expect(defaultRuptureFormat("1 contre 1", "duels")).toBe("duels");
    expect(defaultRuptureFormat("Atelier perso", "together")).toBe("together");
  });
});

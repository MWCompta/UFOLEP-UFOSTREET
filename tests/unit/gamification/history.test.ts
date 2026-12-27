import { describe, expect, it } from "vitest";
import { remontada, standingsAfterRound, suspense } from "@/domain/gamification/history";
import { buildInput, type FixtureSpec, type SlotKey } from "./fixture";

type Outcome = "W" | "D" | "L";
type Duel = [string, Outcome, string];
const OTHER = { W: "L", D: "D", L: "W" } as const;

/** Chaque duel joué est prévu au planning ; `extra` complète ou remplace. */
function tournament(
  teams: FixtureSpec["teams"],
  rounds: Partial<Record<SlotKey, Duel[]>>,
  extra: Partial<FixtureSpec> = {},
) {
  const entries = Object.entries(rounds) as [SlotKey, Duel[]][];
  const results = entries.flatMap(([slot, duels]) =>
    duels.map(([a, o, b]) => ({ slot, workshop: `w-${a}${b}`, outcomes: { [a]: o, [b]: OTHER[o] } })),
  );
  const input = buildInput({
    teams,
    slots: entries.map(([slot]) => slot),
    matches: results.map((r) => ({ slot: r.slot, workshop: r.workshop, teams: Object.keys(r.outcomes) })),
    results,
    ...extra,
  });
  // Barème de test : défaite à 0 (dans le barème par défaut elle vaut autant qu'un nul).
  for (const r of input.results.results) for (const t of r.teams) if (t.outcome === "loss") t.points = 0;
  return input;
}

const ids = (list: string) => list.split("").map((id) => ({ id }));
const six = ids("ABCDEF");

// Seul critère : les points (égalités = même place). A est seule dernière après r1.
const comeback: Partial<Record<SlotKey, Duel[]>> = {
  r1: [["A", "L", "B"], ["C", "D", "D"], ["E", "D", "F"]], // B 4 ; C D E F 2 ; A 0 (6e)
  r2: [["A", "W", "C"], ["B", "L", "D"], ["E", "W", "F"]], // D E 6 ; A B 4 (3e) ; C F 2
  r3: [["A", "W", "B"], ["C", "W", "D"], ["E", "D", "F"]], // A E 8 (1res) ; C D 6 ; B F 4
};

describe("classement après un tour", () => {
  it("une rupture placée après r1 compte avec r1, pas avant ni après", () => {
    const input = tournament(ids("ABC"), {
      r1: [["A", "D", "B"]],
      b0: [["C", "W", "A"]],
      r2: [["A", "W", "B"]],
    });
    const points = (round: number) =>
      Object.fromEntries(standingsAfterRound(input, "g1", round).map((t) => [t.teamId, t.points]));
    // Points de repos de C (4) compris pour r1.
    expect(points(1)).toEqual({ A: 2, B: 2, C: 8 });
    expect(points(2)).toEqual({ A: 6, B: 2, C: 12 });
  });

  it("retire les équipes forfait", () => {
    const input = tournament(ids("ABC"), { r1: [["A", "W", "B"]] }, { status: { A: "forfeit" } });
    expect(standingsAfterRound(input, "g1", 1).map((t) => t.teamId)).toEqual(["C", "B"]);
  });
});

describe("remontada", () => {
  it("groupe de 5 équipes → null (non proposée) pour tous", () => {
    const input = tournament(ids("ABCDE"), { r1: [["A", "W", "B"]] });
    expect(remontada(input)).toEqual({ A: null, B: null, C: null, D: null, E: null });
  });

  it("6 équipes, A 6e après r1 puis 1re après r3 → won (rang ≤ ceil(6/3)=2)", () => {
    expect(remontada(tournament(six, comeback)).A).toBe("won");
  });

  it("égalité : la place partagée compte (rang affiché)", () => {
    // Après r2, D seule devant, A ex aequo 2e : dans le premier tiers. A était seule 6e après r1.
    const input = tournament(six, { r1: comeback.r1, r2: [["A", "W", "C"], ["B", "L", "D"], ["E", "D", "F"]] });
    expect(remontada(input).A).toBe("won");
  });

  it("reste won si A redescend ensuite", () => {
    const input = tournament(six, {
      ...comeback,
      r4: [["A", "L", "B"], ["C", "W", "D"], ["E", "W", "F"]],
      r5: [["A", "L", "C"], ["B", "W", "D"], ["E", "W", "F"]],
    });
    expect(standingsAfterRound(input, "g1", 5).findIndex((t) => t.teamId === "A")).toBeGreaterThan(1);
    expect(remontada(input).A).toBe("won");
  });

  it("rien tant que le tour n'est pas entièrement saisi", () => {
    const input = tournament(six, comeback);
    input.results.results = input.results.results.filter((r) => !(r.round === 3 && r.workshopId === "w-EF"));
    expect(remontada(input).A).toBe("pending");
    input.closed = true;
    expect(remontada(input).A).toBe("won");
  });

  it("1er tiers sans être passé par les 2 dernières places → failed à la fin, pending avant", () => {
    expect(remontada(tournament(six, comeback)).B).toBe("failed");
    const unfinished = tournament(six, comeback, { closed: false });
    unfinished.snapshot.matches.push({
      phase: "rotation", round: 4, breakIndex: null, workshopId: "w", groupId: "g1", teamIds: ["A", "B"],
    });
    expect(remontada(unfinished).B).toBe("pending");
  });

  it("équipe forfait retirée du classement et de n", () => {
    // 7 équipes dont G forfait (qui gagne tout) : n = 6, A reste dernière puis 1re.
    const input = tournament(
      [...six, { id: "G" }],
      comeback,
      { status: { G: "forfeit" } },
    );
    expect(remontada(input).A).toBe("won");
    expect(remontada(input).G).toBe("failed");
    // 6 équipes dont une forfait : n = 5, non proposée.
    const five = tournament(six, comeback, { status: { F: "forfeit" } });
    expect(remontada(five).A).toBeNull();
  });
});

describe("suspense", () => {
  const three = ids("ABC");

  it("écart 1er-2e = 4 avant le dernier tour → won après le dernier tour", () => {
    // Après r1 : A 4 (victoire), C 4 (repos), B 0 ; après r2 : A 8, B 4 (repos), C 4.
    const rounds: Partial<Record<SlotKey, Duel[]>> = {
      r1: [["A", "W", "B"]],
      r2: [["A", "W", "C"]],
      r3: [["B", "W", "C"]],
    };
    expect(suspense(tournament(three, rounds))).toBe("won");
    const before = tournament(three, rounds);
    before.results.results = before.results.results.filter((r) => r.round !== 3);
    expect(suspense(before)).toBe("pending");
  });

  it("écart 6 dans tous les groupes → failed après les derniers tours ; pending avant", () => {
    // Après r2 : A 12, puis B 6 (repos + nul) : écart 6.
    const rounds: Partial<Record<SlotKey, Duel[]>> = {
      r1: [["A", "W", "B"]],
      r2: [["A", "W", "C"]],
      r3: [["B", "D", "C"]],
      r4: [["A", "D", "B"]],
    };
    const input = tournament(three, rounds);
    const top = standingsAfterRound(input, "g1", 3).map((t) => t.points);
    expect(top[0] - top[1]).toBe(6);
    expect(suspense(input)).toBe("failed");
    input.results.results = input.results.results.filter((r) => r.round !== 4);
    expect(suspense(input)).toBe("pending");
  });

  it("résultat manquant avant le dernier tour → pending, même dernier tour complet", () => {
    const rounds: Partial<Record<SlotKey, Duel[]>> = {
      r1: [["A", "W", "B"]],
      r2: [["A", "W", "C"]],
      r3: [["B", "W", "C"]],
    };
    for (const missing of [{ round: 1 }, { round: 2 }]) {
      const input = tournament(three, rounds);
      input.results.results = input.results.results.filter((r) => r.round !== missing.round);
      expect(suspense(input)).toBe("pending");
    }
    const rupture = tournament(three, { r1: rounds.r1, b0: [["B", "D", "C"]], r2: rounds.r2, r3: rounds.r3 });
    rupture.results.results = rupture.results.results.filter((r) => r.phase !== "rupture");
    expect(suspense(rupture)).toBe("pending");
  });

  describe("plusieurs groupes", () => {
    const two = [...three, ...["D", "E", "F"].map((id) => ({ id, group: "g2" }))];
    // g1 : écart 6 avant le dernier tour (raté). g2 : écart 4 (acquis).
    const rounds: Partial<Record<SlotKey, Duel[]>> = {
      r1: [["A", "W", "B"], ["D", "W", "E"]],
      r2: [["A", "W", "C"], ["D", "W", "F"]],
      r3: [["B", "D", "C"], ["E", "W", "F"]],
      r4: [["A", "D", "B"], ["D", "D", "E"]],
    };
    const without = (round: number, teamId: string) => {
      const input = tournament(two, rounds);
      input.results.results = input.results.results.filter(
        (r) => !(r.round === round && r.teams.some((t) => t.teamId === teamId)),
      );
      return input;
    };

    it("un groupe raté et un en attente → pending", () => {
      expect(suspense(without(4, "D"))).toBe("pending");
    });

    it("un groupe acquis → won, même si l'autre est raté ou en attente", () => {
      expect(suspense(tournament(two, rounds))).toBe("won");
      expect(suspense(without(4, "A"))).toBe("won");
    });
  });

  it("groupe de 2 équipes ignoré", () => {
    const input = tournament(ids("AB"), { r1: [["A", "D", "B"]], r2: [["A", "D", "B"]] });
    expect(suspense(input)).toBe("pending");
    input.closed = true;
    expect(suspense(input)).toBe("failed");
  });

  it("tournoi clos sans résultat au dernier tour → failed", () => {
    const input = tournament(three, { r1: [["A", "D", "B"]], r2: [["A", "D", "C"]] }, { closed: true });
    input.results.results = [];
    expect(suspense(input)).toBe("failed");
  });
});

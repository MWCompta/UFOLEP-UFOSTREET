import { describe, expect, it } from "vitest";
import {
  availableCards,
  CARD_FORFEIT_LOCKED,
  forfeitWithStoredCard,
  matchCards,
  recordCardChange,
  type CardChanges,
} from "@/lib/results/card-usage";

describe("cartes coachs de la session (écran de saisie)", () => {
  it("carte jouée dans une autre rencontre : retirée ; pas dans la rencontre qui l'a jouée", () => {
    const changes = recordCardChange({}, "m1", { a: null, b: null }, { a: "cheh", b: null });
    expect(availableCards("a", "m2", ["cheh", "double_point"], changes)).toEqual(["double_point"]);
    expect(availableCards("a", "m1", ["cheh", "double_point"], changes)).toEqual(["cheh", "double_point"]);
    expect(availableCards("b", "m2", ["cheh"], changes)).toEqual(["cheh"]);
  });

  it("carte retirée ou échangée dans une autre rencontre : de nouveau disponible", () => {
    // Au chargement, m1 avait « coach_duel » pour a (donc absente des cartes restantes).
    let changes: CardChanges = recordCardChange({}, "m1", { a: "coach_duel" }, { a: "cheh" });
    expect(availableCards("a", "m2", ["cheh", "double_point"], changes)).toEqual(["coach_duel", "double_point"]);
    // Deuxième enregistrement : l'état au chargement est gardé.
    changes = recordCardChange(changes, "m1", { a: "cheh" }, { a: null });
    expect(changes.m1.before).toEqual({ a: "coach_duel" });
    expect(availableCards("a", "m2", ["cheh", "double_point"], changes)).toEqual([
      "cheh",
      "coach_duel",
      "double_point",
    ]);
  });

  it("équipe forfait : aucune carte jouée", () => {
    expect(
      matchCards([
        { teamId: "a", card: "cheh", forfeit: true },
        { teamId: "b", card: "double_point" },
        { teamId: "c" },
      ]),
    ).toEqual({ a: null, b: "double_point", c: null });
  });
});

describe("forfaits en correction après la fin du tournoi", () => {
  it("équipe forfait qui a joué une carte enregistrée : bloqué ; sans carte : permis", () => {
    const stored = { a: "cheh" as const, b: null };
    expect(forfeitWithStoredCard([{ teamId: "a", forfeit: true }, { teamId: "b" }], stored)).toBe(true);
    expect(forfeitWithStoredCard([{ teamId: "a" }, { teamId: "b", forfeit: true }], stored)).toBe(false);
    expect(forfeitWithStoredCard([{ teamId: "a", forfeit: false }], stored)).toBe(false);
    expect(CARD_FORFEIT_LOCKED).toBe(
      "Cette équipe a joué une carte coach : elle ne peut pas être déclarée forfait après la fin du tournoi.",
    );
  });
});

import { describe, expect, it } from "vitest";
import { palmaresDoc } from "@/lib/pdf/palmares";
import type { Closure, ClosureRow, ClosureUnit } from "@/lib/closure/results";

const tournament = { name: "UFO Street Nancy", location: "Nancy", dates: "samedi 20 juin 2026" };

const row = (n: number, over: Partial<ClosureRow> = {}): ClosureRow => ({
  rank: n,
  teamId: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId: "cA",
  points: 10 - n,
  bonus: 0,
  played: 2,
  wins: 1,
  draws: 0,
  losses: 1,
  goalDiff: 0,
  goalsFor: 0,
  forfeit: false,
  ...over,
});

const podium = (n: number, name: string) => ({
  teamId: `t${n}`,
  categoryId: "cA",
  number: n,
  name,
  place: n,
  label: n === 1 ? "1er" : `${n}e`,
  points: 10 - n,
});

const unit = (over: Partial<ClosureUnit>): ClosureUnit => ({
  id: "cA",
  label: "11-14 ans",
  categoryIds: ["cA"],
  complete: true,
  gaps: { missingMatches: 0, finals: "none" },
  podium: [],
  finalRows: [],
  ...over,
});

const closure: Closure = {
  units: [
    unit({ podium: [podium(1, "Les Aigles"), podium(2, "Les Faucons")], finalRows: [row(1), row(2)] }),
    unit({
      id: "cB",
      label: "15-17 ans",
      categoryIds: ["cB"],
      complete: false,
      podium: [podium(1, "Les Loups")],
      finalRows: [row(3, { name: "Les Loups", rank: 1 })],
    }),
  ],
  proposals: [],
  matches: [],
};

/** Tout le texte du document, à plat. */
function texts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node && typeof node === "object") return Object.values(node).flatMap(texts);
  return [];
}

describe("palmaresDoc", () => {
  it("contient chaque podium et la mention des unités incomplètes", () => {
    const all = texts(palmaresDoc(closure, [], { tournament }).content).join("\n");
    for (const s of ["11-14 ans", "15-17 ans", "Les Aigles", "Les Faucons", "Les Loups", "1er", "2e"]) {
      expect(all).toContain(s);
    }
    expect(all.match(/Résultats incomplets/g)).toHaveLength(1);
    expect(all).toContain("UFO Street Nancy");
  });

  it("section des qualifiées seulement si non vide", () => {
    const without = texts(palmaresDoc(closure, [], { tournament }).content).join("\n");
    expect(without).not.toContain("Qualifiées pour la finale nationale");
    const withQ = texts(
      palmaresDoc(closure, [{ categoryLabel: "11-14 ans", teamName: "Les Aigles" }], { tournament }).content,
    ).join("\n");
    expect(withQ).toContain("Qualifiées pour la finale nationale");
  });

  it("tournoi sans aucun résultat : un document sans erreur", () => {
    const empty: Closure = {
      units: [unit({ complete: false }), unit({ id: "cB", label: "15-17 ans", complete: false })],
      proposals: [],
      matches: [],
    };
    const doc = palmaresDoc(empty, [], { tournament });
    const all = texts(doc.content).join("\n");
    expect(all.match(/Résultats incomplets/g)).toHaveLength(2);
    expect(all).toContain("Aucun résultat.");
  });

  it("forfait et catégorie d'un groupe fusionné, comme le classeur Résultats", () => {
    const merged: Closure = {
      units: [
        unit({
          label: "Mixte + Féminine",
          categoryIds: ["cA", "cB"],
          podium: [podium(1, "Les Aigles")],
          finalRows: [row(1, { name: "Les Aigles" }), row(2, { name: "Les Ours", categoryId: "cB", forfeit: true })],
        }),
      ],
      proposals: [],
      matches: [],
    };
    const categories = [
      { id: "cA", label: "Mixte" },
      { id: "cB", label: "Féminine" },
    ];
    const all = texts(palmaresDoc(merged, [], { tournament, categories }).content);
    expect(all).toContain("n° 1 Les Aigles (Mixte)");
    expect(all).toContain("n° 2 Les Ours (Féminine) (forfait)");
  });

  it("couleurs du thème", () => {
    const doc = palmaresDoc(closure, [], { tournament, colors: { primary: "#123456", onPrimary: "#fefefe" } });
    expect(JSON.stringify(doc)).toContain("#123456");
  });
});

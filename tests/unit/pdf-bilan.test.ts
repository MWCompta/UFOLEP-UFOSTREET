import { describe, expect, it } from "vitest";
import type { Content } from "pdfmake/interfaces";
import { bilanDoc } from "@/lib/pdf/bilan";
import { DAYS_LOAD_ERROR, managerStatsView } from "@/lib/stats/manager-view";
import { input, sport } from "../fixtures/manager-stats";

const tournament = { name: "UFO Street Nancy", location: "Nancy", dates: "samedi 20 juin 2026" };

/** Tout le texte d'un contenu pdfmake, dans l'ordre. */
function texts(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    return ["text", "stack", "columns", "ul", "ol", "table", "body"].flatMap((k) => (k in o ? texts(o[k]) : []));
  }
  return [];
}

const withHighlights = {
  ...sport,
  teams: [
    { teamId: "t1", name: "Les Aigles", categoryId: "c1", groupId: "c1", rank: 1 },
    { teamId: "t2", name: "Les Faucons", categoryId: "c1", groupId: "c1", rank: 2 },
  ].map((t) => ({
    ...t,
    points: 12,
    wins: 3,
    draws: 0,
    losses: 0,
    goalsFor: 9,
    goalsAgainst: 2,
    biggestWin: 4,
    longestWinStreak: 3,
    ruptures: 0,
    story: 0,
    finalsPath: null,
    familyPoints: [],
    radar: [],
  })),
  highlights: [
    {
      groupId: "c1",
      label: "11-14 ans",
      bestAttack: { teamId: "t1", goalsFor: 9 },
      bestDefense: { teamId: "t2", goalsAgainst: 2 },
      biggestWin: { teamIds: ["t1", "t2"] as [string, string], gap: 4, workshop: "Foot" },
    },
  ],
};

describe("bilanDoc", () => {
  const doc = bilanDoc(managerStatsView(input({ sport: withHighlights })), { tournament });
  const all = texts(doc.content as Content).join("\n");

  it("contient participation, podiums, faits marquants, organisation et audience", () => {
    expect(all).toContain("BILAN");
    expect(all).toContain("Participation");
    expect(all).toContain("Licences + UFOPASS : 212 / 250");
    expect(all).toContain("Podiums");
    expect(all).toContain("n° 3 Les Aigles");
    expect(all).toContain("Meilleure attaque");
    expect(all).toContain("Organisation");
    expect(all).toContain("non disponible");
    expect(all).toContain("Corrections de score");
    expect(all).toContain("Audience");
    expect(all).toContain("321");
    expect(doc.info?.title).toBe("Bilan · UFO Street Nancy");
  });

  it("sans statistiques sportives : la section le dit", () => {
    const d = bilanDoc(managerStatsView(input({ sport: null, podiums: [] })), { tournament });
    expect(texts(d.content as Content).join("\n")).toContain("Statistiques sportives non disponibles.");
  });

  it("journées datées ; planning illisible : message d'erreur au lieu du tableau", () => {
    expect(all).toContain("Jour 1 · samedi 20 juin 2026");
    const d = bilanDoc(managerStatsView(input({ days: null, sport: null, podiums: [] })), { tournament });
    const text = texts(d.content as Content).join("\n");
    expect(text).toContain(DAYS_LOAD_ERROR);
    expect(text).not.toContain("Aucune journée au planning publié.");
  });

  it("podium sans points (classement final) : « — »", () => {
    const faucons = (doc.content as Content[]).flatMap((c) => texts(c)).join("|");
    expect(faucons).toContain("n° 5 Les Faucons|—");
  });

  it("aucune clé ni forme de donnée personnelle (nom, prénom, naissance, licence, adresse) dans le document", () => {
    // Seuls noms propres admis : équipes, ateliers, communes, structures, tournoi.
    const serialized = JSON.stringify(doc);
    for (const key of ["firstName", "lastName", "first_name", "last_name", "birthDate", "licenceNumber", "address"]) {
      expect(serialized).not.toContain(key);
    }
    expect(all).not.toMatch(/\d{2}\/\d{2}\/\d{4}/);
  });
});

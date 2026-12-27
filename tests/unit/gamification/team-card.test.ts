import { describe, expect, it } from "vitest";
import type { GamificationState } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";
import { cardAwards, fit, teamCardLines, trophyGrid, trophyLabel, type TeamCardData } from "@/lib/gamification/team-card";

const card: TeamCardData = {
  name: "Les Comètes",
  number: 7,
  category: "11-14 ans",
  rank: 2,
  radar: [],
  trophies: [],
  challenges: [],
  badges: [],
  tournament: "UFOSTREET Nancy",
  logos: { ufolep: "/a.png", ufolep54: "/b.png", structure: null },
};

describe("teamCardLines", () => {
  it("numéro et nom en capitales, catégorie · tournoi, rang, pied", () => {
    expect(teamCardLines(card)).toEqual({
      title: "N° 7 LES COMÈTES",
      subtitle: "11-14 ans · UFOSTREET Nancy",
      rankLabel: "2e du groupe",
      footer: "Fais vivre le ballon",
    });
  });

  it("sans numéro : nom seul", () => {
    expect(teamCardLines({ ...card, number: null }).title).toBe("LES COMÈTES");
  });

  it("rang 1 au féminin, sans rang : vide", () => {
    expect(teamCardLines({ ...card, rank: 1 }).rankLabel).toBe("1re du groupe");
    expect(teamCardLines({ ...card, rank: null }).rankLabel).toBe("");
  });
});

describe("cardAwards", () => {
  const workshops = [
    { id: "w1", label: "Panna" },
    { id: "w2", label: "Basket" },
  ];
  const state: GamificationState = {
    teams: {
      a: [
        { code: "serie", state: "won" },
        { code: "invaincus", state: "failed" },
        { code: "meilleure_attaque", workshopId: "w1", state: "pending" },
        { code: "meilleure_attaque", workshopId: "w2", state: "pending" },
        { code: "demarrage", state: "pending" },
      ],
    },
    collective: [],
    progress: { played: 1, planned: 2 },
  };

  it("en cours : défis acquis en trophées, à réussir en silhouette (une seule Meilleure attaque), ratés omis", () => {
    expect(cardAwards("a", state, null, workshops)).toEqual({
      trophies: [{ code: "serie", label: "Série" }],
      challenges: [
        { code: "meilleure_attaque", label: "Meilleure attaque", state: "pending" },
        { code: "demarrage", label: "Démarrage canon", state: "pending" },
      ],
    });
  });

  it("clos : trophées enregistrés de l'équipe avec leur rareté, aucun défi", () => {
    const data: PublicGamification = {
      badges: [],
      scoredWorkshopIds: [],
      freeze: null,
      checks: [],
      launchDelays: [],
      trophies: {
        teams: [
          { teamId: "a", code: "meilleure_attaque", workshopId: "w2" },
          { teamId: "b", code: "serie", workshopId: null },
        ],
        collective: [],
        rarity: { scope: "tournament", teams: 8, counts: { meilleure_attaque: 2 } },
      },
    };
    expect(cardAwards("a", state, data, workshops)).toEqual({
      trophies: [{ code: "meilleure_attaque", label: "Meilleure attaque · Basket", rarity: "25 % des équipes du tournoi" }],
      challenges: [],
    });
  });
});

describe("trophées en trop (« +n »)", () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => i);

  it("tient dans les cases : tout est montré", () => {
    expect(fit(items(9), 9)).toEqual({ shown: items(9), more: 0 });
    expect(fit(items(12), 12)).toEqual({ shown: items(12), more: 0 });
  });

  it("au-delà : la dernière case est laissée à « +n »", () => {
    expect(fit(items(10), 9)).toEqual({ shown: items(8), more: 2 });
    expect(fit(items(13), 12)).toEqual({ shown: items(11), more: 2 });
  });

  it("9 cases avec la rareté ou des défis en cours, 12 sinon", () => {
    const trophy = { code: "serie" as const, label: "Série" };
    const pending = { ...trophy, state: "pending" as const };
    expect(trophyGrid({ trophies: [{ ...trophy, rarity: "25 % des équipes du tournoi" }], challenges: [] }).max).toBe(9);
    expect(trophyGrid({ trophies: [trophy], challenges: [pending] }).max).toBe(9);
    expect(trophyGrid({ trophies: [trophy], challenges: [] }).max).toBe(12);
  });
});

describe("trophyLabel", () => {
  it.each([
    "Meilleure attaque · Street Golf",
    "Meilleure attaque · Sport et citoyenneté",
    "Meilleure attaque · Parcours d'agilité urbaine et jonglage en relais par équipes",
    "Meilleure attaque · Anticonstitutionnellement",
  ])("atelier entier, 3 lignes au plus : %s", (label) => {
    const { lines, size } = trophyLabel(label);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(lines.join(" ").replace(/- /g, "-")).toBe(label);
    expect(size).toBeLessThanOrEqual(22);
  });

  it("nom court en 22 px", () => {
    expect(trophyLabel("Meilleure attaque · Panna")).toEqual({ lines: ["Meilleure attaque", "· Panna"], size: 22 });
  });
});

import { describe, expect, it } from "vitest";
import type { GamificationState } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";
import { cardAwards, teamCardLines, type TeamCardData } from "@/lib/gamification/team-card";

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

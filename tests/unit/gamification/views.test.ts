import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChallengeCard } from "@/components/gamification/ChallengeCard";
import { ChallengeShield } from "@/components/gamification/ChallengeShield";
import { CollectiveChallenges } from "@/components/gamification/CollectiveChallenges";
import { ProgressBar, progressPercent } from "@/components/gamification/ProgressBar";
import { badgeTiers, TeamBadges } from "@/components/gamification/TeamBadges";
import { rarityLabel, trophyOverflow, TrophyStrip } from "@/components/gamification/TrophyStrip";
import { LoyaltyBadge } from "@/components/loyalty/LoyaltyBadge";

const workshops = [
  { id: "w1", label: "Foot à 5" },
  { id: "w2", label: "Jonglage" },
];
const count = (html: string, re: RegExp) => (html.match(re) ?? []).length;

describe("fonctions de présentation", () => {
  it("paliers : nuls retirés, du plus haut au plus bas", () => {
    expect(badgeTiers([12, 0, 3, 6, 1])).toEqual([10, 5, 3, 1]);
    expect(badgeTiers([0])).toEqual([]);
  });

  it("rareté : entier, au moins 1 %, périmètre", () => {
    expect(rarityLabel(2, 24, "tournament")).toBe("8 % des équipes du tournoi");
    expect(rarityLabel(1, 300, "season")).toBe("1 % des équipes de la saison");
    expect(rarityLabel(0, 24, "tournament")).toBe("1 % des équipes du tournoi");
    expect(rarityLabel(0, 0, "tournament")).toBe("");
  });

  it("trophées en liste : au plus 3 puis le reste", () => {
    expect(trophyOverflow(5)).toEqual({ shown: 3, more: 2 });
    expect(trophyOverflow(2)).toEqual({ shown: 2, more: 0 });
  });

  it("avancement en pourcentage", () => {
    expect(progressPercent(0, 0)).toBe(0);
    expect(progressPercent(21, 50)).toBe(42);
  });
});

describe("rendu des composants", () => {
  it("badge fixe : un seul SVG, sans animation", () => {
    const html = renderToStaticMarkup(createElement(LoyaltyBadge, { tier: 10, size: 18, still: true }));
    expect(count(html, /<svg\b/g)).toBe(1);
    expect(html).not.toContain("<animate");
    expect(html).not.toMatch(/class="[^"]*(hidden|badge-)/);
  });

  it("badges d'équipe : en liste fixes et chevauchés, sur la page animés ; rien sans palier", () => {
    const list = renderToStaticMarkup(createElement(TeamBadges, { previous: [3, 12, 0], size: "list" }));
    expect(list).toContain('aria-label="2 badges de fidélité"');
    expect(list).toContain("flex-nowrap");
    expect(count(list, /-ml-1\.5/g)).toBe(1);
    expect(list).toContain('width="18"');
    expect(list).not.toContain("<animate");
    expect(list.indexOf("10 UFOSTREET")).toBeLessThan(list.indexOf("3 UFOSTREET"));
    const page = renderToStaticMarkup(createElement(TeamBadges, { previous: [3], size: "page" }));
    expect(page).toContain('aria-label="1 badge de fidélité"');
    expect(page).toContain('width="28"');
    expect(page).toContain("<animate");
    expect(renderToStaticMarkup(createElement(TeamBadges, { previous: [0], size: "list" }))).toBe("");
  });

  it("écusson : nom et état ; raté estompé", () => {
    const shield = (state: "pending" | "won" | "failed") =>
      renderToStaticMarkup(createElement(ChallengeShield, { code: "muraille", state, size: 48 }));
    expect(shield("won")).toContain('aria-label="Muraille, acquis"');
    expect(shield("pending")).toContain('aria-label="Muraille, à réussir"');
    expect(shield("failed")).toContain('aria-label="Muraille, raté"');
    expect(shield("failed")).toContain('opacity="0.4"');
    expect(shield("won")).toContain("#FFD400");
    expect(shield("pending")).not.toContain("#FFD400");
  });

  it("carte de défis : une ligne par atelier pour Meilleure attaque", () => {
    const html = renderToStaticMarkup(
      createElement(ChallengeCard, {
        challenges: [
          { code: "serie", state: "won" },
          { code: "meilleure_attaque", workshopId: "w1", state: "pending" },
          { code: "meilleure_attaque", workshopId: "w2", state: "failed" },
        ],
        workshops,
      }),
    );
    expect(count(html, /<li\b/g)).toBe(3);
    expect(html).toContain("Meilleure attaque · Foot à 5");
    expect(html).toContain("Meilleure attaque · Jonglage");
    expect(html).toContain("3 victoires de suite");
  });

  it("défis collectifs : état en clair, non proposé caché, à venir avant le premier match", () => {
    const render = (played: number) =>
      renderToStaticMarkup(
        createElement(CollectiveChallenges, {
          collective: [
            { code: "personne_banc", state: "pending" },
            { code: "zero_forfait", state: "won" },
            { code: "dans_les_temps", state: "failed" },
            { code: "tous_presents", state: "not_offered" },
          ],
          progress: { played, planned: 50 },
        }),
      );
    expect(render(0)).toContain("À venir");
    const html = render(21);
    expect(html).toContain("En cours");
    expect(html).toContain("Réussi");
    expect(html).toContain("Raté");
    expect(html).not.toContain("Tous présents");
    expect(html).toContain("42 % des matchs joués");
  });

  it("barre d'avancement accessible", () => {
    const html = renderToStaticMarkup(createElement(ProgressBar, { played: 21, planned: 50 }));
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="42"');
    expect(html).toContain("42 % des matchs joués");
  });

  it("trophées : 3 écussons et « +n » en liste ; nom, atelier et rareté sur la page", () => {
    const teamTrophies = [
      { code: "serie" as const, workshopId: null },
      { code: "meilleure_attaque" as const, workshopId: "w1" },
      { code: "muraille" as const, workshopId: null },
      { code: "rebond" as const, workshopId: null },
      { code: "demarrage" as const, workshopId: null },
    ];
    const rarity = { scope: "tournament" as const, teams: 24, counts: { serie: 2 } };
    const list = renderToStaticMarkup(createElement(TrophyStrip, { teamTrophies, size: "list", workshops }));
    expect(count(list, /<svg\b/g)).toBe(3);
    expect(count(list, /width="18"/g)).toBe(3);
    expect(list).toContain("+2");
    const page = renderToStaticMarkup(createElement(TrophyStrip, { teamTrophies, rarity, size: "page", workshops }));
    expect(count(page, /width="48"/g)).toBe(5);
    expect(page).toContain("Meilleure attaque · Foot à 5");
    expect(page).toContain("8 % des équipes du tournoi");
    expect(renderToStaticMarkup(createElement(TrophyStrip, { teamTrophies: [], size: "list", workshops }))).toBe("");
  });
});

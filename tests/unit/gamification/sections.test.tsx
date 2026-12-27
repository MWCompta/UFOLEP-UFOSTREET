import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TeamGamification } from "@/components/gamification/TeamGamification";
import { CollectiveSection } from "@/components/gamification/TournamentChallenges";
import type { GamificationState } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";

const hook = vi.hoisted(() => ({ value: {} as unknown }));
vi.mock("@/components/gamification/useGamification", () => ({ useGamification: () => hook.value }));

const state: GamificationState = {
  teams: { a: [{ code: "serie", state: "pending" }] },
  collective: [{ code: "personne_banc", state: "pending" }],
  progress: { played: 1, planned: 2 },
};

const closed = (collective: NonNullable<PublicGamification["trophies"]>["collective"]): PublicGamification => ({
  badges: [],
  scoredWorkshopIds: [],
  freeze: null,
  checks: [],
  launchDelays: [],
  trophies: {
    teams: [{ teamId: "a", code: "demarrage", workshopId: null }],
    collective,
    rarity: { scope: "tournament", teams: 8, counts: { demarrage: 2 } },
  },
});

describe("TeamGamification, tournoi clos", () => {
  it("trophées enregistrés et leur rareté, sans carte de défis", () => {
    hook.value = { state, data: closed([]), workshops: [] };
    const html = renderToStaticMarkup(<TeamGamification slug="s" teamId="a" results={null} />);
    expect(html).toContain("Trophées");
    expect(html).toContain("Démarrage canon");
    expect(html).toContain("25 % des équipes du tournoi");
    expect(html).not.toContain(">Défis<");
    expect(html).not.toContain("Série");
  });
});

describe("TeamGamification, carte d'équipe", () => {
  const card = { name: "A", number: 1, category: "c", tournament: "t", structureLogoUrl: null };
  const button = (data: PublicGamification | null) => {
    hook.value = { state, data, workshops: [] };
    const html = renderToStaticMarkup(<TeamGamification slug="s" teamId="a" results={null} card={card} />);
    return html.match(/<button[^>]*>/)![0];
  };

  it("lecture en erreur : téléchargement désactivé, même avec des défis calculés", () => {
    expect(button(null)).toContain('disabled=""');
  });

  it("lecture réussie : actif", () => {
    expect(button({ ...closed([]), trophies: null })).not.toContain('disabled=""');
  });
});

describe("CollectiveSection", () => {
  const render = (s: GamificationState | null, d: PublicGamification | null) =>
    renderToStaticMarkup(<CollectiveSection state={s} data={d} />);

  it("après la clôture, les états enregistrés l'emportent sur les états calculés", () => {
    const html = render(state, closed([{ code: "personne_banc", state: "won" }]));
    expect(html).toContain("Réussi");
    expect(html).not.toContain("En cours");
    expect(html).toContain("50 % des matchs joués");
  });

  it("états enregistrés montrés même sans calcul, sans barre", () => {
    const html = render(null, closed([{ code: "zero_forfait", state: "failed" }]));
    expect(html).toContain("Raté");
    expect(html).not.toContain("progressbar");
  });

  it("clos sans état enregistré : ni titre ni liste", () => {
    expect(render(state, closed([]))).toBe("");
  });
});

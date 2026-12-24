import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HighlightsSection, PublicStatsUnavailable, WorkshopsSection } from "@/components/stats/PublicStats";
import type { PublicStatsView } from "@/lib/stats/public-view";

const view: PublicStatsView = {
  teams: [],
  compareWith: {},
  rankEvolution: [],
  highlights: [{ groupId: "g", label: "11-14 ans", bestAttack: null, bestDefense: null, biggestWin: null }],
  workshops: [],
  participation: null,
};

describe("sections sportives : niveau de titre", () => {
  it("page publique : h2 puis h3", () => {
    const html = renderToStaticMarkup(<HighlightsSection view={view} />);
    expect(html).toMatch(/<h2 id="highlights"[^>]*>Faits marquants<\/h2>/);
    expect(html).toMatch(/<h3[^>]*>11-14 ans<\/h3>/);
  });

  it("onglet du chargé, sous « Sport » : h3 puis h4", () => {
    const html = renderToStaticMarkup(<HighlightsSection view={view} level={3} />);
    expect(html).toMatch(/<h3 id="highlights"[^>]*>Faits marquants<\/h3>/);
    expect(html).toMatch(/<h4[^>]*>11-14 ans<\/h4>/);
    expect(renderToStaticMarkup(<WorkshopsSection workshops={[]} level={3} />)).toMatch(/<h3 id="workshops"/);
  });
});

describe("statistiques sportives indisponibles", () => {
  const participation = {
    teams: 4,
    players: 12,
    byCategory: [{ categoryId: "u13", label: "U13", teams: 4, players: 12 }],
    averageAge: 12.5,
    girls: 5,
    boys: 7,
    cities: 3,
  };

  it("sans planning : message puis participation", () => {
    const html = renderToStaticMarkup(<PublicStatsUnavailable reason="no_schedule" participation={participation} />);
    expect(html).toContain("Aucun résultat publié pour ce tournoi.");
    expect(html).toMatch(/<h2 id="participation"[^>]*>Participation<\/h2>/);
    expect(html.indexOf("Aucun résultat publié")).toBeLessThan(html.indexOf("Participation"));
  });

  it("lecture en erreur : message puis participation ; sous le seuil : message seul", () => {
    const html = renderToStaticMarkup(
      <PublicStatsUnavailable reason="read_error" participation={participation} onRetry={() => {}} />,
    );
    expect(html).toContain("Réessayer");
    expect(html).toContain('id="participation"');
    expect(renderToStaticMarkup(<PublicStatsUnavailable reason="no_schedule" participation={null} />)).not.toContain(
      'id="participation"',
    );
  });
});

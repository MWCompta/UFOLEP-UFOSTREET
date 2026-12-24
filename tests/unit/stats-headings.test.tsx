import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HighlightsSection, WorkshopsSection } from "@/components/stats/PublicStats";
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

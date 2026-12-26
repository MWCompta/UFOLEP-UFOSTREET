import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RankingTable, type RankingRow } from "@/components/results/RankingTable";

const row = (place: string | number, name: string, played: number, forfeit = false): RankingRow => ({
  teamId: name,
  place,
  number: null,
  name,
  category: null,
  forfeit,
  points: played * 3,
  bonus: 0,
  played,
  wins: played,
  draws: 0,
  losses: 0,
  goalDiff: 0,
});

const highlighted = (html: string) =>
  (html.match(/<tr[^>]*>/g) ?? []).filter((tr) => tr.includes("bg-secondary/25")).length;

describe("RankingTable : première place surlignée", () => {
  it("1er (ex æquo compris) surligné, pas les suivants", () => {
    const html = renderToStaticMarkup(
      <RankingTable rows={[row(1, "A", 2), row(1, "B", 2), row(3, "C", 2)]} caption="Mixte" empty="" />,
    );
    expect(highlighted(html)).toBe(2);
  });

  it("avant le premier match (tout le monde 1er sans avoir joué) : rien de surligné", () => {
    const html = renderToStaticMarkup(<RankingTable rows={[row(1, "A", 0), row(1, "B", 0)]} caption="Mixte" empty="" />);
    expect(highlighted(html)).toBe(0);
  });

  it("classement final : « 1er » surligné ; en-tête noir", () => {
    const html = renderToStaticMarkup(
      <RankingTable rows={[row("1er", "A", 3), row("2e", "B", 3)]} caption="Mixte" final empty="" />,
    );
    expect(highlighted(html)).toBe(1);
    expect(html).toContain('<tr class="bg-primary text-on-primary">');
  });
});

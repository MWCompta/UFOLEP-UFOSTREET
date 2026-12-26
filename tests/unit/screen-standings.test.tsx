import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ScreenStandings } from "@/components/screen/ScreenStandings";
import type { StandingsTableRow } from "@/lib/results/standings-tables";

const row = (rank: number, name: string, played: number, forfeit = false): StandingsTableRow => ({
  rank,
  teamId: name,
  number: null,
  name,
  categoryId: "c",
  points: played * 3,
  bonus: 0,
  played,
  wins: played,
  draws: 0,
  losses: 0,
  goalDiff: 0,
  goalsFor: 0,
  forfeit,
  category: null,
});

const render = (rows: StandingsTableRow[]) =>
  renderToStaticMarkup(<ScreenStandings label="Mixte" rows={rows} page={1} pages={1} showBonus={false} />);
const bodyRows = (html: string) => html.slice(html.indexOf("<tbody")).match(/<tr[^>]*>/g) ?? [];
const highlighted = (html: string) => bodyRows(html).filter((tr) => tr.includes("border-secondary")).length;
const yellowCells = (html: string) => (html.match(/<td[^>]*bg-secondary/g) ?? []).length;

describe("ScreenStandings : 1re place surlignée", () => {
  it("avant le premier match (toutes les équipes 1res sans avoir joué) : rien de surligné", () => {
    const html = render([row(1, "A", 0), row(1, "B", 0), row(1, "C", 0)]);
    expect(highlighted(html)).toBe(0);
    expect(yellowCells(html)).toBe(0);
    expect(html).not.toContain("text-on-secondary");
  });

  it("1er (ex æquo compris) surligné une fois des matchs joués, pas les suivants ni un forfait", () => {
    const html = render([row(1, "A", 2), row(1, "B", 2), row(3, "C", 2), row(1, "D", 2, true)]);
    expect(highlighted(html)).toBe(2);
    const trs = bodyRows(html);
    expect(trs.filter((tr) => tr.includes("text-on-secondary"))).toHaveLength(2);
    expect(trs[3]).toContain("text-muted");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BarChart } from "@/components/stats/BarChart";
import { RadarChart } from "@/components/stats/RadarChart";
import { RankLineChart } from "@/components/stats/RankLineChart";

const srTable = /<table class="sr-only">.*<\/table>/;

describe("graphiques : rendu statique", () => {
  it("radar : noms des séries, axe sans valeur « — », jamais NaN, tableau équivalent", () => {
    const axes = [
      { familyId: "a", label: "Tir", value: 0.5 },
      { familyId: "b", label: "Passe", value: null },
    ];
    const html = renderToStaticMarkup(
      <RadarChart title="Radar" label="Les Lions" compare={axes} compareLabel="Les Tigres" axes={axes} />,
    );
    expect(html).toMatch(srTable);
    const table = html.match(srTable)![0];
    expect(table).toContain("Les Lions");
    expect(table).toContain("Les Tigres");
    expect(table).toContain("<td>—</td>");
    expect(html).not.toContain("NaN");
    expect(html).not.toContain("Équipe");
    expect(html).not.toContain("Comparaison");
  });

  it("rang : ex æquo en « ×N », tableau équivalent, jamais NaN", () => {
    const html = renderToStaticMarkup(
      <RankLineChart
        title="Rang"
        rounds={[1, 2]}
        series={[
          { label: "A", ranks: [1, 1] },
          { label: "B", ranks: [2, 1] },
          { label: "C", ranks: [null, null] },
        ]}
      />,
    );
    expect(html).toMatch(srTable);
    expect(html).toContain(">×2</text>");
    expect(html).not.toContain("NaN");
  });

  it("barres : libellé long tronqué dans le dessin, complet dans le titre et le tableau", () => {
    const label = "Communauté de communes des Portes de la Sologne et du Val de Loire";
    const html = renderToStaticMarkup(<BarChart title="Communes" bars={[{ label, value: 0 }]} />);
    expect(html).toMatch(srTable);
    expect(html.match(srTable)![0]).toContain(label);
    expect(html).toContain(`<title>${label} : 0</title>`);
    expect(html).toMatch(/<text y="14">[^<]*…<\/text>/);
    expect(html).not.toContain("NaN");
  });
});

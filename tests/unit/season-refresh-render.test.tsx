import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReadyLists } from "@/components/season/DuplicatePairs";
import { RefreshError } from "@/components/season/RefreshError";

const fiche = (id: string, first: string) => ({
  playerId: id,
  firstName: first,
  lastName: "Martin",
  birthDate: "2012-05-04",
  tournament: "UFOSTREET Nancy",
  startsOn: "2026-10-03",
});
const pair = (x: string, y: string) => ({ a: fiche(x, "Léa"), b: fiche(y, "Léo") });
const noop = () => {};

function render(refreshError?: string) {
  return renderToStaticMarkup(
    <ReadyLists
      state={{
        kind: "ready",
        pairs: [pair("p1", "p2"), pair("p3", "p4")],
        decisions: [{ ...pair("p5", "p6"), same: true, decidedAt: "2026-12-01T10:00:00Z" }],
        refreshError,
      }}
      settled={[]}
      pending={false}
      onRetry={noop}
      onDecide={noop}
      onUndo={noop}
    />,
  );
}

describe("personnes en double : boutons décrits par leurs fiches", () => {
  it("chaque bouton de décision et « Annuler la décision » pointe vers le bloc de fiches de sa paire", () => {
    const html = render();
    const ids = [...html.matchAll(/<div id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    const described = [...html.matchAll(/<button[^>]*aria-describedby="([^"]+)"[^>]*>([^<]*)</g)].map((m) => [
      m[1],
      m[2],
    ]);
    expect(described).toEqual([
      [ids[0], "C&#x27;est la même personne"],
      [ids[0], "Personnes différentes"],
      [ids[1], "C&#x27;est la même personne"],
      [ids[1], "Personnes différentes"],
      [ids[2], "Annuler la décision"],
    ]);
  });
});

describe("relecture en erreur après une décision", () => {
  it("alerte avec « Réessayer », les listes restent affichées", () => {
    const html = render("Les personnes en double possible ne peuvent pas être chargées.");
    expect(html).toMatch(
      /role="alert"[^>]*><p>Les personnes en double possible ne peuvent pas être chargées\.<\/p><button[^>]*>Réessayer<\/button>/,
    );
    expect(html).toContain("Annuler la décision");
  });

  it("RefreshError : message et bouton « Réessayer »", () => {
    const html = renderToStaticMarkup(<RefreshError message="Erreur." onRetry={noop} />);
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/<button[^>]*type="button"[^>]*>Réessayer<\/button>/);
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HelpBrowser } from "@/components/aide/HelpBrowser";
import type { HelpSection } from "@/content/aide/sections";

const base = { intro: "Intro.", blockers: [], faq: [{ q: "Question ?", a: "Réponse." }] };
const SECTIONS: HelpSection[] = [
  { id: "staff", title: "Staff", ...base },
  {
    id: "jour-j",
    title: "Le jour J",
    ...base,
    checklist: {
      title: "Fiche du jour J",
      steps: [
        { title: "La veille", items: ["Imprimer les fiches d'atelier.", "Ouvrir les liens staff."] },
        { title: "En cas de panne", items: ["Continuer sur papier."] },
      ],
    },
  },
];

describe("HelpBrowser : fiche d'une section", () => {
  const html = renderToStaticMarkup(<HelpBrowser sections={SECTIONS} />);
  it("affiche les étapes de la fiche, dans l'ordre, en listes", () => {
    expect(html).toContain("Fiche du jour");
    const veille = html.indexOf("La veille");
    const panne = html.indexOf("En cas de panne");
    expect(veille).toBeGreaterThan(-1);
    expect(panne).toBeGreaterThan(veille);
    expect(html).toMatch(/<li[^>]*>Imprimer les fiches d&#x27;atelier\.<\/li>/);
    expect(html).toMatch(/<li[^>]*>Continuer sur papier\.<\/li>/);
  });
  it("une section sans fiche n'en affiche pas", () => {
    expect(html.match(/Fiche du jour/g)).toHaveLength(1);
  });
});

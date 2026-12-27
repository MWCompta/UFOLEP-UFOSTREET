import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Tour } from "@/components/tutorial/Tour";
import type { TourStep } from "@/content/tutorial/tours";

const steps: TourStep[] = [
  { target: null, title: "Bienvenue", body: "Premier texte." },
  { target: "aide", title: "Aide", body: "Second texte." },
];
const noop = () => {};

describe("Tour", () => {
  it("1re étape : pas de « Précédent », « Passer » et « 1 / n » présents, rôle dialog", () => {
    const html = renderToStaticMarkup(<Tour tourId="decouverte" steps={steps} onClose={noop} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).not.toContain("Précédent");
    expect(html).toContain("Passer");
    expect(html).toContain("Suivant");
    expect(html).not.toContain("Terminer");
    expect(html).toContain("1 / 2");
    expect(html).toContain("Bienvenue");
    expect(html).toContain("Premier texte.");
  });

  it("le dialogue est nommé par le titre de l'étape", () => {
    const html = renderToStaticMarkup(<Tour tourId="decouverte" steps={steps} onClose={noop} />);
    const labelledby = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(labelledby).toBeTruthy();
    expect(html).toMatch(new RegExp(`id="${labelledby}"[^>]*>Bienvenue<`));
  });

  it("une seule étape : « Terminer » au lieu de « Suivant »", () => {
    const html = renderToStaticMarkup(<Tour tourId="administration" steps={[steps[0]]} onClose={noop} />);
    expect(html).toContain("Terminer");
    expect(html).not.toContain("Suivant");
    expect(html).toContain("1 / 1");
  });

  it("aucune étape : rien n'est rendu", () =>
    expect(renderToStaticMarkup(<Tour tourId="premier_tournoi" steps={[]} onClose={noop} />)).toBe(""));
});

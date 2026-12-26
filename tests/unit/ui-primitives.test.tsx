import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, buttonClass } from "@/components/ui/Button";
import { YesNo } from "@/components/ui/Field";
import { StatTile } from "@/components/ui/StatTile";
import { StatusTag } from "@/components/ui/StatusTag";
import { BRAND, BRAND_ALT } from "@/lib/brand/assets";

describe("boîte à outils urbaine : rendu statique", () => {
  it("étiquette de statut : « En cours » avec son point, « Brouillon » sans", () => {
    const live = renderToStaticMarkup(<StatusTag status="in_progress" />);
    expect(live).toContain("En cours");
    expect(live).toContain('data-status-dot=""');
    const draft = renderToStaticMarkup(<StatusTag status="draft" />);
    expect(draft).toContain("Brouillon");
    expect(draft).not.toContain("data-status-dot");
  });

  it("oui / non : deux boutons radio de même nom, « oui » coché, groupe nommé par le libellé", () => {
    const html = renderToStaticMarkup(<YesNo name="q" label="Inscriptions en ligne" value={true} />);
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(2);
    expect(radios.every((r) => r.includes('name="q"'))).toBe(true);
    const oui = radios.find((r) => r.includes('value="oui"'))!;
    const non = radios.find((r) => r.includes('value="non"'))!;
    expect(oui).toContain("checked");
    expect(non).not.toContain("checked");
    const group = html.match(/<div[^>]*role="radiogroup"[^>]*aria-labelledby="([^"]+)"/);
    expect(group).not.toBeNull();
    expect(html).toContain(`id="${group![1]}"`);
    expect(html).toContain("Inscriptions en ligne");
  });

  it("oui / non : « non » coché quand la valeur est fausse", () => {
    const html = renderToStaticMarkup(<YesNo name="q" label="Q" value={false} />);
    const radios = html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    expect(radios.find((r) => r.includes('value="non"'))).toContain("checked");
    expect(radios.find((r) => r.includes('value="oui"'))).not.toContain("checked");
  });

  it("oui / non : les choix suivent l'état désactivé et le focus clavier des boutons radio", () => {
    const html = renderToStaticMarkup(<YesNo name="q" label="Q" value={true} />);
    const choices = html.match(/<input[^>]*type="radio"[^>]*\/><span class="([^"]+)"/g) ?? [];
    expect(choices).toHaveLength(2);
    for (const c of choices) {
      expect(c).toContain("peer-disabled:opacity-50");
      expect(c).toContain("peer-disabled:cursor-not-allowed");
      expect(c).toContain("peer-focus-visible:outline-primary");
      expect(c).toContain("peer-focus-visible:ring-secondary");
    }
  });

  it("oui / non : choix coché visible en contraste élevé (couleurs système Highlight)", () => {
    const html = renderToStaticMarkup(<YesNo name="q" label="Q" value={true} />);
    const choices = html.match(/<input[^>]*type="radio"[^>]*\/><span class="([^"]+)"/g) ?? [];
    expect(choices).toHaveLength(2);
    for (const c of choices) {
      expect(c).toContain("forced-colors:peer-checked:[forced-color-adjust:none]");
      expect(c).toContain("forced-colors:peer-checked:bg-[Highlight]");
      expect(c).toContain("forced-colors:peer-checked:text-[HighlightText]");
    }
  });

  it("boutons : danger rouge, principal jaune", () => {
    expect(renderToStaticMarkup(<Button variant="danger">Supprimer</Button>)).toContain("bg-accent");
    expect(buttonClass("primary", "lg")).toContain("bg-secondary");
    expect(buttonClass("secondary", "md")).toContain("bg-primary");
  });

  it("chiffre clé : valeur et libellé", () => {
    const html = renderToStaticMarkup(<StatTile value={16} label="Équipes inscrites" />);
    expect(html).toContain(">16<");
    expect(html).toContain("Équipes inscrites");
  });

  it("logos : chemins publics et textes alternatifs", () => {
    expect(BRAND.ufolep.color).toBe("/brand/ufolep-couleur.png");
    expect(BRAND.ufolep54.white).toBe("/brand/ufolep54-blanc.png");
    expect(BRAND.wall).toBe("/brand/texture-mur.png");
    expect(BRAND_ALT.ufolep54).toBe("UFOLEP Meurthe-et-Moselle");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinalsFormatFields } from "@/components/espace/FinalsFormatFields";
import { HELP_SECTIONS } from "@/content/aide/sections";
import { DEFAULT_FINALS } from "@/domain/tournament/finals";

const radios = (html: string) => html.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];

describe("choix du format de phase finale", () => {
  it("ne propose pas « Personnalisé »", () => {
    const html = renderToStaticMarkup(<FinalsFormatFields initial={DEFAULT_FINALS} />);
    expect(radios(html)).toHaveLength(7);
    expect(html).not.toContain("Personnalisé");
    expect(html).not.toContain('value="custom"');
  });

  it("un tournoi déjà réglé sur « Personnalisé » garde sa valeur, grisée, avec « bientôt disponible »", () => {
    const html = renderToStaticMarkup(
      <FinalsFormatFields initial={{ ...DEFAULT_FINALS, format: "custom", qualifiers: 6 }} />,
    );
    const custom = radios(html).find((r) => r.includes('value="custom"'));
    expect(custom).toContain("disabled");
    expect(custom).toContain("checked");
    expect(html).toContain("Personnalisé (bientôt disponible)");
    // Un bouton désactivé n'est pas envoyé : la valeur part avec un champ caché.
    expect(html).toMatch(/<input type="hidden" name="finalsFormat" value="custom"\/>/);
  });

  it("l'aide ne cite plus « Personnalisé »", () => {
    expect(JSON.stringify(HELP_SECTIONS.find((s) => s.id === "format"))).not.toContain("Personnalisé");
  });
});

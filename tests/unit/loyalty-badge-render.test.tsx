import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoyaltyBadge, PlayerLoyaltyBadges } from "@/components/loyalty/LoyaltyBadge";
import { OtherCommitteeBadge } from "@/components/loyalty/OtherCommitteeBadge";
import { LOYALTY_TIERS, loyaltyLabel } from "@/lib/loyalty/badges";

describe("badges de fidélité : rendu statique", () => {
  it("chaque palier : image accessible au libellé exact, chiffre au centre, jamais NaN", () => {
    for (const tier of LOYALTY_TIERS) {
      const html = renderToStaticMarkup(<LoyaltyBadge tier={tier} />);
      expect(html).toContain('role="img"');
      expect(html).toContain(`aria-label="${loyaltyLabel(tier)}"`);
      expect(html).toMatch(new RegExp(`<text[^>]*>${tier}</text>`));
      expect(html).not.toContain("NaN");
      expect(html).not.toContain("undefined");
    }
  });

  it("neuf dessins distincts (hors chiffre), de plus en plus travaillés", () => {
    const shapes = LOYALTY_TIERS.map((tier) =>
      renderToStaticMarkup(<LoyaltyBadge tier={tier} />)
        .replace(/<text[^>]*>\d+<\/text>/, "")
        .replace(/<title>[^<]*<\/title>/, "")
        .replace(/aria-label="[^"]*"/, "")
        .replace(/loyalty-fill-[\w-]+/g, "g"),
    );
    expect(new Set(shapes).size).toBe(9);
    const elements = shapes.map((s) => (s.match(/<(polygon|circle|path)\b/g) ?? []).length);
    for (let i = 1; i < elements.length; i++) expect(elements[i]).toBeGreaterThanOrEqual(elements[i - 1]);
    expect(elements[8]).toBeGreaterThan(elements[0]);
  });

  it("deux badges du même palier sur une page : identifiants de dégradé distincts et référencés", () => {
    const html = renderToStaticMarkup(
      <>
        <LoyaltyBadge tier={3} />
        <LoyaltyBadge tier={3} />
      </>,
    );
    const ids = [...html.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z][\w-]*$/);
      expect(html).toContain(`url(#${id})`);
    }
  });

  it("badge autre département : libellé exact, forme différente", () => {
    const html = renderToStaticMarkup(<OtherCommitteeBadge />);
    expect(html).toContain('aria-label="Déjà venu·e à un UFOSTREET dans un autre département"');
    expect(html).toContain("<rect");
    expect(html).not.toContain("NaN");
  });

  it("badges d'un·e joueur·se : rien sans participation passée ni autre département", () => {
    expect(renderToStaticMarkup(<PlayerLoyaltyBadges badge={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<PlayerLoyaltyBadges badge={{ playerId: "p", previous: 0, otherCommittee: false }} />)).toBe("");
    const both = renderToStaticMarkup(<PlayerLoyaltyBadges badge={{ playerId: "p", previous: 6, otherCommittee: true }} />);
    expect(both).toContain('aria-label="5 UFOSTREET déjà faits"');
    expect(both).toContain('aria-label="Déjà venu·e à un UFOSTREET dans un autre département"');
    const other = renderToStaticMarkup(<PlayerLoyaltyBadges badge={{ playerId: "p", previous: 0, otherCommittee: true }} />);
    expect(other).not.toContain("UFOSTREET déjà");
    expect(other).toContain("autre département");
  });
});

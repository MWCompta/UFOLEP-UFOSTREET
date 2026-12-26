import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LoyaltyBadge, PlayerLoyaltyBadges } from "@/components/loyalty/LoyaltyBadge";
import { OtherCommitteeBadge } from "@/components/loyalty/OtherCommitteeBadge";
import { LOYALTY_TIERS, loyaltyLabel, type LoyaltyTier } from "@/lib/loyalty/badges";

/** Les deux SVG d'un badge : animé (écran) et fixe (impression, moins d'animations). */
function svgs(tier: LoyaltyTier) {
  const html = renderToStaticMarkup(<LoyaltyBadge tier={tier} />);
  const all = [...html.matchAll(/<svg\b[\s\S]*?<\/svg>/g)].map((m) => m[0]);
  const animated = all.filter((s) => /class="[^"]*motion-reduce:hidden print:hidden/.test(s));
  const still = all.filter((s) => /class="hidden motion-reduce:block print:block/.test(s));
  return { html, all, animated, still };
}
const orbitStars = (svg: string) => (svg.match(/data-orbit-star/g) ?? []).length;
const EXPECTED_STARS: Record<LoyaltyTier, number> = { 1: 0, 2: 0, 3: 1, 4: 2, 5: 3, 7: 4, 10: 7 };

describe("badges de fidélité : rendu statique", () => {
  it("chaque palier : un conteneur image au libellé exact, deux SVG masqués aux lecteurs d'écran", () => {
    for (const tier of LOYALTY_TIERS) {
      const { html, all, animated, still } = svgs(tier);
      expect(html.match(/role="img"/g)).toHaveLength(1);
      expect(html.match(/aria-label="[^"]*"/g)).toEqual([`aria-label="${loyaltyLabel(tier)}"`]);
      expect(all).toHaveLength(2);
      expect(animated).toHaveLength(1);
      expect(still).toHaveLength(1);
      for (const svg of all) {
        expect(svg).toMatch(/^<svg[^>]*aria-hidden="true"/);
        expect(svg).toMatch(new RegExp(`<text[^>]*>${tier}</text>`));
        expect(svg).toContain(">UFOSTREET</text>");
      }
      expect(html).not.toContain("NaN");
      expect(html).not.toContain("undefined");
    }
  });

  it("le SVG fixe ne contient aucune animation ; étoiles posées sur leur orbite", () => {
    for (const tier of LOYALTY_TIERS) {
      const { still } = svgs(tier);
      expect(still[0]).not.toMatch(/<animate/);
      expect(still[0]).not.toMatch(/class="[^"]*badge-/);
      expect(orbitStars(still[0])).toBe(EXPECTED_STARS[tier] * 2);
    }
  });

  it("étoiles d'orbite par palier (moitiés arrière et avant), animées le long de l'orbite", () => {
    expect(orbitStars(svgs(1).animated[0])).toBe(0);
    expect(svgs(1).html).not.toContain("animateMotion");
    expect(orbitStars(svgs(3).animated[0])).toBe(2);
    expect(orbitStars(svgs(10).animated[0])).toBe(14);
    for (const tier of LOYALTY_TIERS) {
      const { animated } = svgs(tier);
      expect(orbitStars(animated[0])).toBe(EXPECTED_STARS[tier] * 2);
      expect((animated[0].match(/<animateMotion/g) ?? []).length).toBe(EXPECTED_STARS[tier] * 2);
    }
  });

  it("sept dessins distincts (hors chiffre)", () => {
    const shapes = LOYALTY_TIERS.map((tier) =>
      svgs(tier)
        .still[0].replace(/<text[^>]*>\d+<\/text>/, "")
        .replace(/id="[^"]*"/g, "")
        .replace(/url\(#[^)]*\)/g, "url"),
    );
    expect(new Set(shapes).size).toBe(7);
  });

  it("deux badges du même palier sur une page : identifiants distincts et référencés", () => {
    const html = renderToStaticMarkup(
      <>
        <LoyaltyBadge tier={10} />
        <LoyaltyBadge tier={10} />
      </>,
    );
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[A-Za-z][\w-]*$/);
      expect(html).toContain(`url(#${id})`);
    }
    for (const [, ref] of html.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref);
  });

  it("badge autre département : libellé exact, étiquette inclinée", () => {
    const html = renderToStaticMarkup(<OtherCommitteeBadge />);
    expect(html).toContain('aria-label="Déjà venu·e à un UFOSTREET dans un autre département"');
    expect(html).toContain("<rect");
    expect(html).toContain("tag-tilt");
    expect(html).not.toContain("NaN");
  });

  it("badges d'un·e joueur·se : rien sans participation passée ni autre département", () => {
    expect(renderToStaticMarkup(<PlayerLoyaltyBadges badge={undefined} />)).toBe("");
    expect(renderToStaticMarkup(<PlayerLoyaltyBadges badge={{ playerId: "p", previous: 0, otherCommittee: false }} />)).toBe("");
    const both = renderToStaticMarkup(<PlayerLoyaltyBadges badge={{ playerId: "p", previous: 6, otherCommittee: true }} />);
    expect(both).toContain('aria-label="5 UFOSTREET déjà faits"');
    expect(both).toContain('aria-label="Déjà venu·e à un UFOSTREET dans un autre département"');
    const many = renderToStaticMarkup(<PlayerLoyaltyBadges badge={{ playerId: "p", previous: 15, otherCommittee: false }} />);
    expect(many).toContain('aria-label="10 UFOSTREET déjà faits"');
    const other = renderToStaticMarkup(<PlayerLoyaltyBadges badge={{ playerId: "p", previous: 0, otherCommittee: true }} />);
    expect(other).not.toContain("UFOSTREET déjà");
    expect(other).toContain("autre département");
  });
});

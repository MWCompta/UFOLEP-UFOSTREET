import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SLIDES } from "../../docs/documents/presentation/slides";
import { assertNoSecrets } from "../../scripts/documents/secrets";

const CAPTURES = path.resolve(__dirname, "../../docs/documents/captures");

function texts(slide: (typeof SLIDES)[number]): string[] {
  return [slide.title, slide.line ?? "", ...(slide.points ?? []), slide.notes];
}

describe("SLIDES (présentation partenaires)", () => {
  it("compte 10 à 12 diapositives", () => {
    expect(SLIDES.length).toBeGreaterThanOrEqual(10);
    expect(SLIDES.length).toBeLessThanOrEqual(12);
  });

  it("au plus 3 éléments par diapositive, un titre et des notes non vides", () => {
    for (const slide of SLIDES) {
      expect(slide.title.trim(), slide.title).not.toBe("");
      expect(slide.points?.length ?? 0, slide.title).toBeLessThanOrEqual(3);
      expect(slide.notes.trim(), slide.title).not.toBe("");
    }
  });

  it("donne un discours complet de 6 à 12 phrases par diapositive", () => {
    for (const slide of SLIDES) {
      const sentences = slide.notes.split(/(?<=[.!?…])\s+/).filter((s) => s.trim() !== "");
      expect(sentences.length, slide.title).toBeGreaterThanOrEqual(6);
      expect(sentences.length, slide.title).toBeLessThanOrEqual(12);
    }
  });

  it("ne mentionne ni année, ni avril (aucun événement daté, aucun chiffre)", () => {
    for (const slide of SLIDES) {
      for (const text of texts(slide)) {
        expect(text, slide.title).not.toMatch(/\b20\d\d\b|avril/i);
      }
    }
  });

  it("termine par le contact du porteur", () => {
    const last = SLIDES[SLIDES.length - 1];
    expect(texts(last).join("\n")).toContain("valentin.daux@ligue54.org");
  });

  it("ne contient aucun secret", () => {
    expect(() =>
      assertNoSecrets(SLIDES.flatMap(texts).join("\n"), "docs/documents/presentation/slides.ts"),
    ).not.toThrow();
  });

  it("n'utilise que des captures existantes", () => {
    for (const slide of SLIDES) {
      if (slide.image) expect(existsSync(path.join(CAPTURES, slide.image)), slide.image).toBe(true);
    }
  });
});

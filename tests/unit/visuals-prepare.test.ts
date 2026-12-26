import { describe, expect, it } from "vitest";
import {
  checkVisualInput,
  fitWithin,
  IMAGE_MAX_BYTES,
  LOGO_MAX_WIDTH,
  POSTER_MAX_HEIGHT,
  POSTER_PDF_MAX_BYTES,
} from "@/lib/visuals/prepare";
import { visualPath } from "@/lib/visuals/paths";

describe("limites des visuels", () => {
  it("valeurs du cahier des charges", () => {
    expect(LOGO_MAX_WIDTH).toBe(600);
    expect(POSTER_MAX_HEIGHT).toBe(1600);
    expect(IMAGE_MAX_BYTES).toBe(1048576);
    expect(POSTER_PDF_MAX_BYTES).toBe(10485760);
  });
});

describe("checkVisualInput", () => {
  it("refuse le SVG (logo comme affiche) avec un message", () => {
    const logo = checkVisualInput({ type: "image/svg+xml", size: 10 }, "logo");
    expect(logo.ok).toBe(false);
    if (!logo.ok) expect(logo.message).toMatch(/PNG/);
    expect(checkVisualInput({ type: "image/svg+xml", size: 10 }, "poster").ok).toBe(false);
  });
  it("accepte PNG, JPEG, WebP pour le logo (source image)", () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      expect(checkVisualInput({ type, size: 5_000_000 }, "logo")).toEqual({ ok: true, source: "image" });
    }
  });
  it("PDF accepté pour l'affiche, refusé pour le logo", () => {
    expect(checkVisualInput({ type: "application/pdf", size: 1000 }, "poster")).toEqual({
      ok: true,
      source: "pdf",
    });
    expect(checkVisualInput({ type: "application/pdf", size: 1000 }, "logo").ok).toBe(false);
  });
  it("PDF de plus de 10 Mo refusé, 10 Mo pile accepté", () => {
    const tooBig = checkVisualInput({ type: "application/pdf", size: 10_485_761 }, "poster");
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.message).toMatch(/10 Mo/);
    expect(checkVisualInput({ type: "application/pdf", size: 10_485_760 }, "poster").ok).toBe(true);
  });
  it("fichier vide ou type inconnu refusé", () => {
    expect(checkVisualInput({ type: "image/png", size: 0 }, "logo").ok).toBe(false);
    expect(checkVisualInput({ type: "image/gif", size: 10 }, "poster").ok).toBe(false);
    expect(checkVisualInput({ type: "", size: 10 }, "poster").ok).toBe(false);
  });
});

describe("fitWithin", () => {
  it("réduit à la largeur max en gardant les proportions", () => {
    expect(fitWithin(2000, 1000, 600, null)).toEqual({ width: 600, height: 300 });
  });
  it("n'agrandit jamais", () => {
    expect(fitWithin(300, 100, 600, null)).toEqual({ width: 300, height: 100 });
  });
  it("réduit à la hauteur max", () => {
    expect(fitWithin(1200, 3200, null, 1600)).toEqual({ width: 600, height: 1600 });
  });
  it("respecte les deux bornes et garde au moins 1 px", () => {
    expect(fitWithin(4000, 4000, 600, 300)).toEqual({ width: 300, height: 300 });
    expect(fitWithin(10000, 1, 600, null)).toEqual({ width: 600, height: 1 });
  });
});

describe("visualPath", () => {
  it("chemins de stockage par type", () => {
    expect(visualPath("abc", "logo", 5)).toBe("abc/logo-5.png");
    expect(visualPath("abc", "poster-image", 5)).toBe("abc/affiche-5.webp");
    expect(visualPath("abc", "poster-pdf", 5)).toBe("abc/affiche-5.pdf");
  });
});

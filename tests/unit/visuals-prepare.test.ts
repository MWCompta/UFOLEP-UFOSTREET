import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkVisualInput,
  fitWithin,
  IMAGE_INPUT_MAX_BYTES,
  IMAGE_MAX_BYTES,
  LOGO_MAX_WIDTH,
  POSTER_MAX_HEIGHT,
  POSTER_PDF_MAX_BYTES,
  posterImageExtension,
  preparePosterImage,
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
  it("image de plus de 25 Mo refusée avant tout décodage (logo comme affiche), 25 Mo pile acceptée", () => {
    for (const kind of ["logo", "poster"] as const) {
      const tooBig = checkVisualInput({ type: "image/jpeg", size: IMAGE_INPUT_MAX_BYTES + 1 }, kind);
      expect(tooBig.ok).toBe(false);
      if (!tooBig.ok) expect(tooBig.message).toBe("L'image dépasse 25 Mo : choisissez une image plus légère.");
      expect(checkVisualInput({ type: "image/png", size: IMAGE_INPUT_MAX_BYTES }, kind).ok).toBe(true);
    }
    expect(IMAGE_INPUT_MAX_BYTES).toBe(25 * 1024 * 1024);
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
  it("affiche image en JPEG (repli) : extension jpg", () => {
    expect(visualPath("abc", "poster-image", 5, "jpg")).toBe("abc/affiche-5.jpg");
    expect(visualPath("abc", "poster-image", 5, "webp")).toBe("abc/affiche-5.webp");
  });
});

describe("preparePosterImage sans encodage WebP (Safari)", () => {
  afterEach(() => vi.unstubAllGlobals());

  // Canvas simulé : comme Safari, toBlob rend un PNG quand on demande du WebP.
  function stubCanvas(sizeFor: (type: string, width: number) => number, ops: string[] = []) {
    const calls: { type: string; width: number; height: number }[] = [];
    vi.stubGlobal("createImageBitmap", async () => ({ width: 2000, height: 4000, close: () => {} }));
    vi.stubGlobal("document", {
      createElement: () => {
        const canvas = {
          width: 0,
          height: 0,
          getContext: () => ({
            imageSmoothingQuality: "low",
            set fillStyle(v: string) {
              ops.push(`fillStyle ${v}`);
            },
            fillRect: (x: number, y: number, w: number, h: number) => ops.push(`fillRect ${x},${y},${w},${h}`),
            drawImage: () => ops.push("drawImage"),
          }),
          toBlob: (cb: (b: Blob) => void, type: string) => {
            const actual = type === "image/webp" ? "image/png" : type;
            calls.push({ type: actual, width: canvas.width, height: canvas.height });
            cb(new Blob([new Uint8Array(sizeFor(actual, canvas.width))], { type: actual }));
          },
        };
        return canvas;
      },
    });
    return calls;
  }

  it("repli en JPEG, enregistré en .jpg", async () => {
    const calls = stubCanvas(() => 1000);
    const blob = await preparePosterImage(new Blob(["x"], { type: "image/png" }));
    expect(blob.type).toBe("image/jpeg");
    expect(posterImageExtension(blob)).toBe("jpg");
    expect(calls.at(-1)).toEqual({ type: "image/jpeg", width: 800, height: 1600 });
  });

  it("le JPEG est réduit par paliers de 0,8 jusqu'à 1 Mo", async () => {
    const calls = stubCanvas((type, width) => (type === "image/jpeg" && width <= 640 ? 500_000 : 2_000_000));
    const blob = await preparePosterImage(new Blob(["x"], { type: "image/png" }));
    expect(blob.type).toBe("image/jpeg");
    expect(blob.size).toBeLessThanOrEqual(IMAGE_MAX_BYTES);
    expect(calls.map((c) => c.width)).toEqual([800, 800, 640]);
  });

  it("JPEG : fond blanc peint avant l'image (transparence sinon noire), WebP sans fond", async () => {
    const ops: string[] = [];
    stubCanvas(() => 1000, ops);
    await preparePosterImage(new Blob(["x"], { type: "image/png" }));
    // 1er encodage en WebP (sans fond), puis repli JPEG : fond blanc pleine taille puis image.
    expect(ops).toEqual(["drawImage", "fillStyle #ffffff", "fillRect 0,0,800,1600", "drawImage"]);
  });

  it("WebP pris en charge : extension webp", () => {
    expect(posterImageExtension(new Blob([], { type: "image/webp" }))).toBe("webp");
  });
});

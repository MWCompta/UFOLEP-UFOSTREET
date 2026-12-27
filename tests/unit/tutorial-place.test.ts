import { describe, expect, it } from "vitest";
import { placeBubble } from "@/lib/tutorial/place";

const vp = { width: 1280, height: 800 };
const b = { width: 360, height: 200 };

describe("placeBubble", () => {
  it("écran étroit : feuille en bas", () =>
    expect(placeBubble({ top: 10, left: 10, width: 50, height: 20 }, { width: 320, height: 640 }, b)).toEqual({ mode: "sheet" }));

  it("écran étroit sans cible : feuille aussi", () =>
    expect(placeBubble(null, { width: 639, height: 640 }, b)).toEqual({ mode: "sheet" }));

  it("sans cible : centrée", () => expect(placeBubble(null, vp, b)).toEqual({ mode: "centered" }));

  it("cible de taille nulle ou hors écran : centrée", () => {
    expect(placeBubble({ top: 100, left: 100, width: 0, height: 40 }, vp, b)).toEqual({ mode: "centered" });
    expect(placeBubble({ top: 100, left: 100, width: 200, height: 0 }, vp, b)).toEqual({ mode: "centered" });
    expect(placeBubble({ top: 2000, left: 100, width: 200, height: 40 }, vp, b)).toEqual({ mode: "centered" });
    expect(placeBubble({ top: -100, left: 100, width: 200, height: 40 }, vp, b)).toEqual({ mode: "centered" });
    expect(placeBubble({ top: 100, left: 1400, width: 200, height: 40 }, vp, b)).toEqual({ mode: "centered" });
  });

  it("place sous la cible, 12 px plus bas, centrée sur elle", () =>
    expect(placeBubble({ top: 100, left: 100, width: 200, height: 40 }, vp, b)).toEqual({
      mode: "anchored",
      side: "below",
      top: 152,
      left: 20,
    }));

  it("pas de place dessous : au-dessus", () =>
    expect(placeBubble({ top: 700, left: 100, width: 200, height: 40 }, vp, b)).toEqual({
      mode: "anchored",
      side: "above",
      top: 488,
      left: 20,
    }));

  it("ni dessous ni dessus : centrée", () =>
    expect(placeBubble({ top: 150, left: 100, width: 200, height: 500 }, vp, b)).toEqual({ mode: "centered" }));

  it("cible au bord droit : bulle bornée à 12 px", () =>
    expect(placeBubble({ top: 100, left: 1250, width: 20, height: 20 }, vp, b)).toMatchObject({ left: 1280 - 360 - 12 }));

  it("cible au bord gauche : bulle bornée à 12 px", () =>
    expect(placeBubble({ top: 100, left: 0, width: 20, height: 20 }, vp, b)).toMatchObject({ left: 12 }));
});

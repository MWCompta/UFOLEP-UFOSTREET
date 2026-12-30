import { describe, expect, it } from "vitest";
import { sameConfirmName } from "@/domain/tournament/confirm-name";

describe("sameConfirmName : nom retapé pour confirmer une suppression", () => {
  it("majuscule automatique du clavier de téléphone acceptée", () => {
    expect(sameConfirmName("Test UFOSTREET", "test UFOSTREET")).toBe(true);
  });

  it("casse, accents, espaces en trop ou insécables, apostrophe et tiret typographiques ignorés", () => {
    expect(sameConfirmName("  rdv   ÉTÉ\u00a0nancy ", "RDV Été Nancy")).toBe(true);
    expect(sameConfirmName("Fête de l’été – Metz", "Fête de l'été - Metz")).toBe(true);
    expect(sameConfirmName("Fe\u0302te", "Fête")).toBe(true);
  });

  it("ligatures, signe × et espaces des guillemets français ignorés", () => {
    expect(sameConfirmName("Coeur de ville 3x3", "Cœur de ville 3×3")).toBe(true);
    expect(sameConfirmName("Tournoi «Été»", "Tournoi « Été »")).toBe(true);
  });

  it("un autre nom reste refusé", () => {
    expect(sameConfirmName("test UFOSTREE", "test UFOSTREET")).toBe(false);
    expect(sameConfirmName("", "test UFOSTREET")).toBe(false);
    expect(sameConfirmName("   ", "   ")).toBe(false);
  });
});

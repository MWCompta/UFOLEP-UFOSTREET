import { describe, expect, it } from "vitest";
import { moveHeroImage, withoutHeroImage } from "@/lib/admin/hero-images";

describe("photos d'accueil : opérations sur la liste", () => {
  it("retire une photo présente, null si absente", () => {
    expect(withoutHeroImage(["a.png", "b.png"], "a.png")).toEqual(["b.png"]);
    expect(withoutHeroImage(["a.png"], "z.png")).toBeNull();
  });
  it("monte et descend une photo", () => {
    expect(moveHeroImage(["a", "b", "c"], "c", "up")).toEqual(["a", "c", "b"]);
    expect(moveHeroImage(["a", "b", "c"], "a", "down")).toEqual(["b", "a", "c"]);
  });
  it("ne déplace pas au-delà des bords ni une photo absente", () => {
    expect(moveHeroImage(["a", "b"], "a", "up")).toBeNull();
    expect(moveHeroImage(["a", "b"], "b", "down")).toBeNull();
    expect(moveHeroImage(["a", "b"], "z", "up")).toBeNull();
  });
  it("ne modifie pas la liste d'origine", () => {
    const list = ["a", "b"];
    moveHeroImage(list, "b", "up");
    expect(list).toEqual(["a", "b"]);
  });
});

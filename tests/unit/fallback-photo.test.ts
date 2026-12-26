import { describe, expect, it } from "vitest";
import { fallbackPhoto } from "@/lib/visuals/fallback-photo";

const PHOTOS = ["https://x/a.jpg", "https://x/b.jpg", "https://x/c.jpg"];

describe("fallbackPhoto", () => {
  it("choisit toujours la même photo pour le même tournoi", () => {
    const id = "6f1c2d3e-0000-4000-8000-000000000abc";
    expect(fallbackPhoto(id, PHOTOS)).toBe(fallbackPhoto(id, PHOTOS));
    expect(PHOTOS).toContain(fallbackPhoto(id, PHOTOS));
  });

  it("somme des codes de caractères de l'identifiant, modulo le nombre de photos", () => {
    // "a" = 97 → 97 % 3 = 1 ; "ab" = 97 + 98 = 195 → 195 % 3 = 0.
    expect(fallbackPhoto("a", PHOTOS)).toBe(PHOTOS[1]);
    expect(fallbackPhoto("ab", PHOTOS)).toBe(PHOTOS[0]);
  });

  it("répartit des tournois différents sur plusieurs photos", () => {
    const picked = new Set(["a", "b", "c"].map((id) => fallbackPhoto(id, PHOTOS)));
    expect(picked.size).toBe(3);
  });

  it("aucune photo : null", () => {
    expect(fallbackPhoto("a", [])).toBeNull();
  });
});

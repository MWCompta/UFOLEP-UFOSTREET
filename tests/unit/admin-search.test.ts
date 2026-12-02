import { describe, expect, it } from "vitest";
import { cleanSearch } from "@/lib/admin/search";

describe("cleanSearch", () => {
  it("conserve un e-mail complet", () => {
    expect(cleanSearch("jean.dupont_2@example.org")).toBe("jean.dupont_2@example.org");
  });
  it("conserve les apostrophes", () => {
    expect(cleanSearch("D'Almeida")).toBe("D'Almeida");
  });
  it("retire les caractères de syntaxe PostgREST et les jokers", () => {
    expect(cleanSearch('a,b(c)"d\\e*f%g')).toBe("a b c d e f g");
    expect(cleanSearch("x),email.eq.(y")).not.toMatch(/[,()]/);
  });
  it("normalise les espaces et limite la longueur", () => {
    expect(cleanSearch("  a   b ")).toBe("a b");
    expect(cleanSearch("a".repeat(200))).toHaveLength(80);
  });
});

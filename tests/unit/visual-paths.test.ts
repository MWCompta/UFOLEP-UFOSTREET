import { describe, expect, it } from "vitest";
import { structureLogo } from "@/lib/brand/tournament-brand";
import { visualPublicUrl } from "@/lib/visuals/paths";

const BASE = "https://exemple.supabase.co";

describe("URL publique d'un visuel de tournoi", () => {
  it("construit l'URL du bucket tournament-assets", () => {
    expect(visualPublicUrl(BASE, "t1/logo-1.png")).toBe(
      `${BASE}/storage/v1/object/public/tournament-assets/t1/logo-1.png`,
    );
  });
  it("null sans chemin ou sans base", () => {
    expect(visualPublicUrl(BASE, null)).toBeNull();
    expect(visualPublicUrl(undefined, "t1/logo-1.png")).toBeNull();
  });
});

describe("logo de structure du bandeau", () => {
  it("alt = nom de la structure, sinon « Structure organisatrice »", () => {
    expect(structureLogo(BASE, "t1/logo-1.png", "Ligue")?.alt).toBe("Ligue");
    expect(structureLogo(BASE, "t1/logo-1.png", null)?.alt).toBe("Structure organisatrice");
    expect(structureLogo(BASE, "t1/logo-1.png", "  ")?.alt).toBe("Structure organisatrice");
  });
  it("sans logo : rien (le nom seul n'apparaît pas)", () => {
    expect(structureLogo(BASE, null, "Ligue")).toBeNull();
  });
});

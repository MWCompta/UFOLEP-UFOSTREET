import { describe, expect, it } from "vitest";
import { hasImageSignature } from "@/lib/admin/logo";
import { SITE_PLAN_MAX_BYTES, sitePlanExtension, sitePlanPublicUrl } from "@/lib/site-plan/image";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);

describe("image du plan du site", () => {
  it("accepte un png de 1 Ko", () => {
    expect(sitePlanExtension({ type: "image/png", size: 1024 })).toBe("png");
  });
  it("accepte jpeg et webp", () => {
    expect(sitePlanExtension({ type: "image/jpeg", size: 10 })).toBe("jpg");
    expect(sitePlanExtension({ type: "image/webp", size: 10 })).toBe("webp");
  });
  it("accepte exactement 2 Mo et refuse 2 Mo + 1 octet", () => {
    expect(sitePlanExtension({ type: "image/png", size: SITE_PLAN_MAX_BYTES })).toBe("png");
    expect(sitePlanExtension({ type: "image/png", size: SITE_PLAN_MAX_BYTES + 1 })).toBeNull();
  });
  it("refuse le svg et un fichier vide", () => {
    expect(sitePlanExtension({ type: "image/svg+xml", size: 100 })).toBeNull();
    expect(sitePlanExtension({ type: "image/png", size: 0 })).toBeNull();
  });
  it("refuse un png déclaré dont les octets sont ceux d'un jpeg", () => {
    expect(hasImageSignature(PNG, "image/png")).toBe(true);
    expect(hasImageSignature(JPEG, "image/png")).toBe(false);
  });
  it("construit l'URL publique du bucket", () => {
    expect(sitePlanPublicUrl("https://x.supabase.co", "a/plan-1.png")).toBe(
      "https://x.supabase.co/storage/v1/object/public/tournament-assets/a/plan-1.png",
    );
    expect(sitePlanPublicUrl(undefined, "a/plan-1.png")).toBeNull();
    expect(sitePlanPublicUrl("https://x.supabase.co", null)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { urlAllowed } from "@/lib/pdf/load-pdfmake";

const ORIGIN = "https://tournois.example.org";
const VISUALS = "https://x.supabase.co/storage/v1/object/public/tournament-assets/";
const allowed = [`${ORIGIN}/fonts/pdf/`, `${ORIGIN}/brand/`, VISUALS];

describe("pdfmake : URL autorisées", () => {
  it("polices, logos du site et visuels du tournoi", () => {
    expect(urlAllowed(allowed, `${ORIGIN}/brand/logo-ufolep.png`, ORIGIN)).toBe(true);
    expect(urlAllowed(allowed, `${VISUALS}0000/logo-1.png`, ORIGIN)).toBe(true);
    expect(urlAllowed(allowed, "/brand/logo-ufolep.png", ORIGIN)).toBe(true);
  });

  it("chemin qui remonte hors du dossier public (« .. », « %2e%2e ») : refusé", () => {
    expect(urlAllowed(allowed, `${VISUALS}0000/../../authenticated/x/secret.png`, ORIGIN)).toBe(false);
    expect(urlAllowed(allowed, `${VISUALS}0000/%2e%2e/%2E%2E/sign/x.png`, ORIGIN)).toBe(false);
    expect(urlAllowed(allowed, `${ORIGIN}/brand/../api/x`, ORIGIN)).toBe(false);
  });

  it("autre hôte ou URL illisible : refusé", () => {
    expect(urlAllowed(allowed, "https://evil.example.com/brand/x.png", ORIGIN)).toBe(false);
    expect(urlAllowed(allowed, "http://[::1", ORIGIN)).toBe(false);
  });
});

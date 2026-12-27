import { describe, expect, it } from "vitest";
import { TOURS } from "@/content/tutorial/tours";
import { TOUR_IDS } from "@/lib/tutorial/types";

describe("TOURS", () => {
  it("un contenu pour chaque parcours", () => expect(Object.keys(TOURS).sort()).toEqual([...TOUR_IDS].sort()));

  it("chaque parcours : bornes de la spec", () => {
    expect(TOURS.decouverte.length).toBeGreaterThanOrEqual(5);
    expect(TOURS.decouverte.length).toBeLessThanOrEqual(6);
    expect(TOURS.administration.length).toBeGreaterThanOrEqual(3);
    expect(TOURS.administration.length).toBeLessThanOrEqual(4);
    expect(TOURS.premier_tournoi.length).toBeGreaterThanOrEqual(5);
    expect(TOURS.premier_tournoi.length).toBeLessThanOrEqual(6);
  });

  it("textes courts : titre ≤ 40 caractères, texte ≤ 220", () => {
    for (const step of Object.values(TOURS).flat()) {
      expect(step.title.length, step.title).toBeGreaterThan(0);
      expect(step.title.length, step.title).toBeLessThanOrEqual(40);
      expect(step.body.length, step.body).toBeGreaterThan(0);
      expect(step.body.length, step.body).toBeLessThanOrEqual(220);
    }
  });

  it("cibles : nom court en kebab-case, ou null", () => {
    for (const step of Object.values(TOURS).flat()) {
      if (step.target !== null) expect(step.target).toMatch(/^[a-z]+(-[a-z]+)*$/);
    }
  });

  it("découverte et administration mènent à l'aide", () => {
    expect(TOURS.decouverte.some((s) => s.target === "aide")).toBe(true);
    expect(TOURS.administration.some((s) => s.target === "aide")).toBe(true);
  });

  it("premier tournoi : onglets dans l'ordre de préparation", () =>
    expect(TOURS.premier_tournoi[0].body).toContain(
      "Infos → Catégories → Ateliers → Format → Inscriptions → Équipes → Planning → Plan du site → Staff",
    ));
});

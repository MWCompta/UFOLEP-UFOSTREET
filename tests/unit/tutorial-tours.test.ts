import { describe, expect, it } from "vitest";
import { stepsFor, TOURS } from "@/content/tutorial/tours";
import type { AppRole, SessionUser } from "@/lib/auth/session-model";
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

const user = (...roles: [AppRole, string | null][]): SessionUser => ({
  id: "u",
  email: "u@example.org",
  firstName: null,
  lastName: null,
  roles: roles.map(([role, committeeId]) => ({ role, committeeId, tournamentId: null })),
});
const targets = (steps: { target: string | null }[]) => steps.map((s) => s.target);

describe("stepsFor", () => {
  it("chargé·e de tournoi rattaché·e à un comité : toutes les étapes", () =>
    expect(stepsFor("decouverte", user(["tournament_manager", "c1"]))).toEqual(TOURS.decouverte));

  it("architecte : toutes les étapes de chaque parcours", () => {
    for (const id of TOUR_IDS) expect(stepsFor(id, user(["architect", null]))).toEqual(TOURS[id]);
  });

  it("responsable de comité seulement : ni « À faire », ni « Mes tournois », ni « Créer un tournoi »", () =>
    expect(targets(stepsFor("decouverte", user(["committee_manager", "c1"])))).toEqual([null, "saison", "aide"]));

  it("chargé·e de tournoi sans comité : pas de « Tableau de saison » (bouton absent)", () =>
    expect(targets(stepsFor("decouverte", user(["tournament_manager", null])))).not.toContain("saison"));

  it("premier tournoi : aucune étape retirée pour un·e chargé·e", () =>
    expect(stepsFor("premier_tournoi", user(["tournament_manager", "c1"]))).toEqual(TOURS.premier_tournoi));
});

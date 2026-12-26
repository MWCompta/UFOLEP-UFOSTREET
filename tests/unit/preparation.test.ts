import { describe, expect, it } from "vitest";
import { nextStep, prepSteps, type PrepStep } from "@/lib/tournaments/preparation";

const step = (key: PrepStep["key"], done: boolean): PrepStep => ({ key, label: key, href: `/x/${key}`, done });

describe("nextStep", () => {
  it("renvoie la première étape non faite, dans l'ordre du parcours", () => {
    const steps = [
      step("categories", true),
      step("workshops", false),
      step("format", true),
      step("registration", false),
      step("schedule", false),
    ];
    expect(nextStep(steps)?.key).toBe("workshops");
  });

  it("renvoie null quand tout est fait", () => {
    const steps = (["categories", "workshops", "format", "registration", "schedule"] as const).map((k) => step(k, true));
    expect(nextStep(steps)).toBeNull();
  });
});

describe("prepSteps", () => {
  const configured = { format: true, registration: true };
  it("5 étapes, libellés courts, liens vers les onglets du tournoi", () => {
    const steps = prepSteps(
      { id: "t1", finalsValid: true, settingsValid: true, settings: { configured } },
      { categories: 2, workshops: 0, scheduleDone: false },
    );
    expect(steps).toEqual([
      { key: "categories", label: "Catégories", href: "/espace/tournois/t1/categories", done: true },
      { key: "workshops", label: "Ateliers", href: "/espace/tournois/t1/ateliers", done: false },
      { key: "format", label: "Format", href: "/espace/tournois/t1/format", done: true },
      { key: "registration", label: "Inscriptions", href: "/espace/tournois/t1/inscriptions", done: true },
      { key: "schedule", label: "Planning publié", href: "/espace/tournois/t1/planning", done: false },
    ]);
  });

  it("format et inscriptions : réglage invalide ou non enregistré => à faire", () => {
    const steps = prepSteps(
      { id: "t1", finalsValid: false, settingsValid: true, settings: { configured: { format: true, registration: false } } },
      { categories: 0, workshops: 1, scheduleDone: true },
    );
    expect(steps.map((s) => s.done)).toEqual([false, true, false, false, true]);
  });
});

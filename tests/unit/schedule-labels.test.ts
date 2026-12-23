import { describe, expect, it } from "vitest";
import { timelineEntryTitle } from "@/lib/schedule/labels";

describe("timelineEntryTitle", () => {
  it("tour : son libellé ; bloc : type puis libellé", () => {
    expect(timelineEntryTitle("round", "Tour 3")).toBe("Tour 3");
    expect(timelineEntryTitle("snack", "Goûter des jeunes")).toBe("Goûter : Goûter des jeunes");
    expect(timelineEntryTitle("rupture", "Agilité")).toBe("Rupture : Agilité");
    expect(timelineEntryTitle("inconnu", "Bloc libre")).toBe("Bloc : Bloc libre");
  });

  it("libellé identique au type (libellé par défaut) ou vide : le type seul", () => {
    expect(timelineEntryTitle("snack", "Goûter")).toBe("Goûter");
    expect(timelineEntryTitle("pause", " pause ")).toBe("Pause");
    expect(timelineEntryTitle("ceremony", "Cérémonie")).toBe("Cérémonie (inauguration…)");
    expect(timelineEntryTitle("show", "")).toBe("Show");
    expect(timelineEntryTitle("finals", "Phase finale")).toBe("Phase finale");
    expect(timelineEntryTitle("finals", "Finales U15")).toBe("Phase finale : Finales U15");
  });
});

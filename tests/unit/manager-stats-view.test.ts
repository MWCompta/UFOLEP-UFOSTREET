import { describe, expect, it } from "vitest";
import type { ClosureSnapshot } from "@/lib/closure/results";
import type { DayTiming } from "@/lib/stats/organisation";
import { managerDays, managerStatsView } from "@/lib/stats/manager-view";
import { organisationStatsSchema } from "@/lib/stats/schemas";
import { days, input, organisation, participation } from "../fixtures/manager-stats";

const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

describe("managerStatsView — participation", () => {
  it("donne le repère Licences + UFOPASS sur 250", () => {
    expect(managerStatsView(input()).participation.threshold).toBe("Licences + UFOPASS : 212 / 250");
  });

  it("affiche « — » pour un taux de présence et un âge moyen absents (aucune équipe)", () => {
    const p = participation({ presenceRate: null, age: { ...participation().age, average: null } });
    const view = managerStatsView(input({ participation: p }));
    expect(value(view.participation.teams, "Taux de présence")).toBe("—");
    expect(view.participation.averageAge).toBe("—");
  });

  it("met en forme le taux de présence et l'âge moyen", () => {
    const view = managerStatsView(input());
    expect(value(view.participation.teams, "Taux de présence")).toBe("77 %");
    expect(view.participation.averageAge).toBe("13,4 ans");
  });

  it("répartit les affiliations par tranche des catégories, TIPO compris", () => {
    const band = managerStatsView(input()).participation.ageBands[0];
    expect(band.label).toBe("11–14 ans");
    expect(band.affiliation).toEqual([
      { label: "Licence", value: 30 },
      { label: "UFOPASS", value: 10 },
      { label: "TIPO", value: 6 },
      { label: "Aucune", value: 10 },
    ]);
  });

  it("donne les tranches par année dans l'ordre des clés", () => {
    const bars = managerStatsView(input()).participation.ageByYear;
    expect(bars.map((b) => b.label)).toEqual([
      "Moins de 11 ans",
      "11 ans",
      "12 ans",
      "13 ans",
      "14 ans",
      "15 ans",
      "16 ans",
      "17 ans",
      "Plus de 17 ans",
    ]);
  });
});

describe("managerStatsView — organisation", () => {
  it("affiche « non disponible » pour une journée sans mesure", () => {
    const [, day2] = managerStatsView(input()).organisation.days!;
    expect(day2.measured).toBe(false);
    expect(day2.actual).toBe("non disponible");
    expect(day2.planned).toBe("3 h 00");
  });

  it("met en forme une journée mesurée et le retard cumulé", () => {
    const view = managerStatsView(input());
    expect(view.organisation.days?.[0]).toMatchObject({
      label: "Jour 1 · samedi 20 juin 2026",
      planned: "3 h 20",
      actual: "3 h 32",
      start: "09:02",
      end: "12:34",
      gap: "+12 min",
      paused: "15 min",
      manualDelays: "2",
      measured: true,
    });
    expect(view.organisation.cumulatedGap).toBe("+12 min");
  });

  it("journée sans date : « Jour N » seul", () => {
    const view = managerStatsView(input({ days: [{ ...days[1], date: undefined }] }));
    expect(view.organisation.days?.[0].label).toBe("Jour 2");
  });

  it("planning illisible : aucune journée (null), retard cumulé « non disponible »", () => {
    const view = managerStatsView(input({ days: null, sport: null, podiums: [] }));
    expect(view.organisation.days).toBeNull();
    expect(view.organisation.cumulatedGap).toBe("non disponible");
  });

  it("aucun planning publié : liste vide", () => {
    expect(managerStatsView(input({ days: [] })).organisation.days).toEqual([]);
  });

  it("retard cumulé « non disponible » sans journée mesurée", () => {
    const view = managerStatsView(input({ days: [days[1]] }));
    expect(view.organisation.cumulatedGap).toBe("non disponible");
  });

  it("avance : écart négatif", () => {
    const early: DayTiming = { ...days[0], actual: { ...days[0].actual!, gapMinutes: -65 } };
    expect(managerStatsView(input({ days: [early] })).organisation.days?.[0].gap).toBe("−1 h 05");
  });

  it("afterClose null : seule la ligne du total des corrections", () => {
    const view = managerStatsView(
      input({ organisation: organisation({ corrections: { total: 3, afterClose: null } }) }),
    );
    expect(view.organisation.corrections).toEqual([{ label: "Corrections de score", value: "3" }]);
  });

  it("afterClose connu : total et corrections après la fin", () => {
    expect(managerStatsView(input()).organisation.corrections).toEqual([
      { label: "Corrections de score", value: "5" },
      { label: "dont après la fin du tournoi", value: "2" },
    ]);
  });

  it("rencontres saisies par atelier et staff", () => {
    const view = managerStatsView(input());
    expect(view.organisation.resultsByWorkshop).toEqual([{ label: "Foot", value: "10 / 12" }]);
    expect(view.organisation.staff).toBe("7");
  });
});

describe("managerStatsView — sport et audience", () => {
  it("podiums par unité, sans statistiques sportives : sport null", () => {
    const view = managerStatsView(input());
    expect(view.sport?.podiums[0].rows).toEqual([
      { place: "1er", team: "n° 3 Les Aigles", points: "12 pts" },
      { place: "2e", team: "n° 5 Les Faucons", points: "" },
    ]);
    expect(managerStatsView(input({ sport: null })).sport).toBeNull();
  });

  it("audience : total et consultations par jour", () => {
    const view = managerStatsView(input());
    expect(view.audience.total).toBe(321);
    expect(view.audience.days).toEqual([
      { label: "19 juin 2026", value: 21 },
      { label: "20 juin 2026", value: 300 },
    ]);
  });
});

describe("managerDays", () => {
  const snapshot = {
    days: [{ dayIndex: 1, date: "2026-06-20", categoryIds: null }],
    timeline: [],
  } as unknown as Pick<ClosureSnapshot, "days" | "timeline">;

  it("planning lu : journées datées", () => {
    expect(managerDays({ ok: true, snapshot }, [])).toEqual([
      { dayIndex: 1, date: "2026-06-20", plannedMinutes: 0, actual: null },
    ]);
  });

  it("aucun planning publié : vide ; planning illisible : null", () => {
    expect(managerDays({ ok: false, reason: "no_schedule" }, [])).toEqual([]);
    expect(managerDays({ ok: false, reason: "read_error" }, [])).toBeNull();
  });
});

describe("organisationStatsSchema", () => {
  it("lit la réponse de tournament_organisation_stats", () => {
    const parsed = organisationStatsSchema.parse({
      events: [
        {
          at: "2026-06-20T07:00:00.123456+00:00",
          kind: "launch",
          dayIndex: 1,
          slot: { kind: "round", round: 1, breakIndex: null, slotSeconds: 600 },
          delayMinutes: null,
          status: null,
        },
        {
          at: "2026-06-20T12:00:00+00:00",
          kind: "status",
          dayIndex: null,
          slot: null,
          delayMinutes: null,
          status: "finished",
        },
      ],
      corrections: { total: 0, afterClose: null },
      staffCount: 0,
      resultsByWorkshop: [],
    });
    expect(parsed.events).toHaveLength(2);
  });

  it("refuse un type d'action inconnu", () => {
    expect(
      organisationStatsSchema.safeParse({
        ...organisation(),
        events: [{ at: "x", kind: "jump", dayIndex: null, slot: null, delayMinutes: null, status: null }],
      }).success,
    ).toBe(false);
  });
});

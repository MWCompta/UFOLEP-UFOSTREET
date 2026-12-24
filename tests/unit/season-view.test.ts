import { describe, expect, it } from "vitest";
import { duplicatePairsSchema, personDecisionsSchema, seasonStatsSchema } from "@/lib/season/schemas";
import { EMPTY_SEASON, NO_COUNTED_TOURNAMENT, seasonView } from "@/lib/season/view";
import { emptySeasonStats, seasonStats } from "../fixtures/season-stats";

const value = (rows: { label: string; value: string }[], label: string) => rows.find((r) => r.label === label)?.value;

describe("seasonStatsSchema", () => {
  it("accepte la forme renvoyée par season_stats, y compris une saison vide", () => {
    expect(seasonStatsSchema.safeParse(seasonStats()).success).toBe(true);
    expect(seasonStatsSchema.safeParse(emptySeasonStats()).success).toBe(true);
  });

  it("refuse un statut inconnu ou une tranche manquante", () => {
    const s = seasonStats();
    expect(seasonStatsSchema.safeParse({ ...s, rows: [{ ...s.rows[0], status: "draft" }] }).success).toBe(false);
    const bands: Record<string, unknown> = { ...s.participation.bands };
    delete bands["15-17"];
    expect(seasonStatsSchema.safeParse({ ...s, participation: { ...s.participation, bands } }).success).toBe(false);
  });
});

describe("duplicatePairsSchema / personDecisionsSchema", () => {
  const fiche = (id: string) => ({
    playerId: id,
    firstName: "Élodie",
    lastName: "Martin",
    birthDate: "2012-05-04",
    tournament: "UFOSTREET Nancy",
    startsOn: "2026-10-03",
  });
  it("accepte les paires et les décisions", () => {
    expect(duplicatePairsSchema.safeParse([{ a: fiche("p1"), b: fiche("p2") }]).success).toBe(true);
    expect(
      personDecisionsSchema.safeParse([
        { a: fiche("p1"), b: fiche("p2"), same: true, decidedAt: "2026-12-24T10:00:00+00:00" },
      ]).success,
    ).toBe(true);
  });
  it("refuse une fiche sans date de naissance", () => {
    const a: Record<string, unknown> = fiche("p1");
    delete a.birthDate;
    expect(duplicatePairsSchema.safeParse([{ a, b: fiche("p2") }]).success).toBe(false);
  });
});

describe("seasonView", () => {
  it("saison vide : message exact, taux « — », aucune ligne", () => {
    const view = seasonView(emptySeasonStats());
    expect(view.empty).toBe("Aucun tournoi pour cette saison");
    expect(EMPTY_SEASON).toBe("Aucun tournoi pour cette saison");
    expect(view.noCounted).toBeNull();
    expect(value(view.teams, "Taux de présence")).toBe("—");
    expect(value(view.teams, "Équipes mixtes")).toBe("0 (—)");
    expect(value(view.players, "Filles")).toBe("0 (—)");
    expect(value(view.loyalty, "Déjà venues à un tournoi précédent de la saison")).toBe("0 (—)");
    expect(view.averageAge).toBe("—");
    expect(view.rows).toEqual([]);
    expect(JSON.stringify(view)).not.toContain("NaN");
  });

  it("tournois sans aucun terminé : note, pas de message vide", () => {
    const s = emptySeasonStats();
    const view = seasonView({ ...s, tournaments: { ...s.tournaments, total: 1 } });
    expect(view.empty).toBeNull();
    expect(view.noCounted).toBe(NO_COUNTED_TOURNAMENT);
  });

  it("met en forme taux, parts, âge moyen et fidélisation", () => {
    const view = seasonView(seasonStats());
    expect(view.empty).toBeNull();
    expect(value(view.teams, "Taux de présence")).toBe("86 %");
    expect(value(view.teams, "Équipes mixtes")).toBe("7 (25 %)");
    expect(value(view.players, "Filles")).toBe("48 (40 %)");
    expect(value(view.players, "QPV")).toBe("30 (25 %)");
    expect(value(view.players, "FRR")).toBe("6 (5 %)");
    expect(value(view.players, "Droit à l'image accordé")).toBe("110 (92 %)");
    expect(view.averageAge).toBe("13,4 ans");
    expect(value(view.loyalty, "Personnes distinctes venues")).toBe("110");
    expect(value(view.loyalty, "Déjà venues à un tournoi précédent de la saison")).toBe("10 (9 %)");
    expect(value(view.tournaments, "Archivé")).toBe("1");
    expect(view.ageBands.map((b) => [b.label, b.total])).toEqual([
      ["11–14 ans", 80],
      ["15–17 ans", 36],
    ]);
    expect(view.affiliation.map((b) => b.label)).toEqual(["Licence", "UFOPASS", "TIPO", "Aucune"]);
  });

  it("ligne « à venir » : statut, inscrit·es, taux « — »", () => {
    const row = seasonView(seasonStats()).rows[2];
    expect(row).toMatchObject({
      name: "UFOSTREET Épinal",
      date: "20/03/2027",
      status: "Inscriptions ouvertes",
      phase: "à venir",
      nationalQualifier: "Oui",
      teams: 5,
      participants: 22,
      presenceRate: "—",
      girlsShare: "—",
      returningShare: "—",
      licencesUfopass: "9 / 250",
    });
  });

  it("ligne en cours et lignes terminées", () => {
    const s = seasonStats();
    const rows = seasonView({ ...s, rows: [...s.rows, { ...s.rows[2], status: "in_progress" }] }).rows;
    expect(rows[3].phase).toBe("en cours");
    expect(rows[0]).toMatchObject({ phase: null, status: "Archivé", returningShare: "0 %", girlsShare: "40 %" });
    expect(rows[1]).toMatchObject({ nationalQualifier: "Non", returningShare: "20 %" });
  });
});

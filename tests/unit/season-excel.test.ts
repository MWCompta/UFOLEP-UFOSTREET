import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { CITY_COLUMNS, seasonFileName, seasonWorkbook, TOURNAMENT_COLUMNS } from "@/lib/season/excel";
import { EMPTY_SEASON, LOYALTY_LIMIT, seasonView } from "@/lib/season/view";
import { emptySeasonStats, seasonStats } from "../fixtures/season-stats";

const options = { season: "2026-2027", scope: "National", excel: ExcelJS };

const values = (sheet: ExcelJS.Worksheet) => {
  const out: unknown[][] = [];
  sheet.eachRow((row) => out.push((row.values as unknown[]).slice(1)));
  return out;
};

describe("seasonWorkbook", () => {
  it("trois feuilles : Totaux, Tournois, Communes, avec leurs en-têtes", async () => {
    const wb = await seasonWorkbook(seasonView(seasonStats()), options);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Totaux", "Tournois", "Communes"]);
    const totals = values(wb.getWorksheet("Totaux")!);
    expect(totals[0]).toEqual(["Saison 2026-2027 – National"]);
    expect(totals[1]).toEqual(["Indicateur", "Valeur"]);
    expect(totals).toContainEqual(["Taux de présence", "86 %"]);
    expect(totals).toContainEqual(["Âge moyen", "13,4 ans"]);
    expect(totals).toContainEqual([LOYALTY_LIMIT]);
    const tournaments = values(wb.getWorksheet("Tournois")!);
    expect(tournaments[1]).toEqual([...TOURNAMENT_COLUMNS]);
    expect(tournaments[4]).toEqual([
      "UFOSTREET Épinal",
      "Vosges",
      "20/03/2027",
      "Inscriptions ouvertes (à venir)",
      "Oui",
      5,
      22,
      "—",
      "—",
      "9 / 250",
      "—",
    ]);
    const cities = values(wb.getWorksheet("Communes")!);
    expect(cities).toEqual([["Saison 2026-2027 – National"], [...CITY_COLUMNS], ["Nancy", "54000", 50], ["Metz", "57000", 40]]);
  });

  it("écrit les chaînes en cellules texte (un nom commençant par = n'est pas une formule)", async () => {
    const wb = await seasonWorkbook(seasonView(seasonStats()), options);
    const cell = wb.getWorksheet("Tournois")!.getRow(6).getCell(1);
    expect(cell.value).toBe("=UFOSTREET Metz");
    expect(cell.numFmt).toBe("@");
  });

  it("saison vide : message et feuilles sans ligne de données", async () => {
    const wb = await seasonWorkbook(seasonView(emptySeasonStats()), options);
    expect(values(wb.getWorksheet("Totaux")!)).toContainEqual([EMPTY_SEASON]);
    expect(values(wb.getWorksheet("Communes")!)).toEqual([["Saison 2026-2027 – National"], [...CITY_COLUMNS]]);
  });

  it("aucune donnée nominative", async () => {
    // Statistiques augmentées de clés nominatives : la vue et le classeur ne les reprennent pas.
    const stats = { ...seasonStats(), firstName: "Élodie", lastName: "Martin-Durand", birthDate: "2012-05-04" };
    const wb = await seasonWorkbook(seasonView(stats), options);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const text = JSON.stringify(wb.worksheets.map(values));
    for (const needle of ["firstName", "lastName", "birthDate", "Élodie", "Martin-Durand", "2012-05-04"]) {
      expect(text).not.toContain(needle);
    }
    expect(buffer.length).toBeGreaterThan(0);
    expect(JSON.stringify(seasonView(stats))).not.toMatch(/firstName|lastName|birthDate|Élodie/);
  });
});

describe("seasonFileName", () => {
  it("nom sans accent ni espace", () => {
    expect(seasonFileName("2026-2027", "54 – Meurthe-et-Moselle")).toBe("saison-2026-2027-54-meurthe-et-moselle.xlsx");
  });
});

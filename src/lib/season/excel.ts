/**
 * Export Excel du tableau de bord de saison (spec module 6c § 6.3) : feuilles « Totaux »,
 * « Tournois » et « Communes ». Aucune donnée nominative : seuls des totaux de la vue sont écrits.
 * Fabriqué dans le navigateur (`ExcelJS` build navigateur chargé à la demande, sauf si l'appelant —
 * les tests — en fournit un). Toute chaîne est écrite en cellule texte (aucune formule).
 */
import type ExcelJSType from "exceljs";
import { pdfFileName } from "@/lib/pdf/common";
import { loadExcelJs } from "@/lib/registration/load-exceljs";
import { LOYALTY_LIMIT, ROWS_NOTE, type Figure, type SeasonView } from "./view";

type ExcelJS = typeof ExcelJSType;
type Cell = string | number | null;

export const TOURNAMENT_COLUMNS = [
  "Tournoi",
  "Comité",
  "Date",
  "Statut",
  "Qualifiant national",
  "Équipes",
  "Participant·es",
  "Taux de présence",
  "Part de filles",
  "Licences + UFOPASS",
  "Part déjà venu·es",
] as const;
export const CITY_COLUMNS = ["Commune", "Code postal", "Participant·es"] as const;

/** « saison-2026-2027-national.xlsx ». */
export function seasonFileName(season: string, scope: string): string {
  return pdfFileName("saison", season, scope).replace(/\.pdf$/, ".xlsx");
}

function addRows(sheet: ExcelJSType.Worksheet, rows: Cell[][]): void {
  for (const values of rows) {
    const row = sheet.addRow(values);
    values.forEach((v, i) => {
      if (typeof v === "string") row.getCell(i + 1).numFmt = "@";
    });
  }
}

function header(sheet: ExcelJSType.Worksheet, rowNumber: number, widths: number[]): void {
  sheet.getRow(rowNumber).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: rowNumber }];
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });
}

const section = (title: string, figures: Figure[]): Cell[][] => [[title], ...figures.map((f) => [f.label, f.value])];

export async function seasonWorkbook(
  view: SeasonView,
  options: { season: string; scope: string; excel?: ExcelJS },
): Promise<ExcelJSType.Workbook> {
  const ExcelJS = options.excel ?? (await loadExcelJs());
  const wb = new ExcelJS.Workbook();
  wb.creator = "UFO Street League";

  const totals = wb.addWorksheet("Totaux");
  addRows(totals, [[`Saison ${options.season} – ${options.scope}`], ["Indicateur", "Valeur"]]);
  totals.getRow(1).font = { bold: true, size: 14 };
  header(totals, 2, [40, 20]);
  const bars = (title: string, list: { label: string; value: number }[]): Cell[][] => [
    [title],
    ...list.map((b) => [b.label, b.value]),
  ];
  addRows(totals, [
    ...(view.empty ? [[view.empty]] : []),
    ...section("Tournois", view.tournaments),
    ...section("Équipes", view.teams),
    ...section("Joueur·ses", [...view.players, { label: "Âge moyen", value: view.averageAge }]),
    ...bars("Âges", view.ageByYear),
    ...bars("Affiliations", view.affiliation),
    ...view.ageBands.flatMap((b) => bars(`Affiliations ${b.label}`, b.affiliation)),
    ...section("Fidélisation", view.loyalty),
    [LOYALTY_LIMIT],
  ]);

  const tournaments = wb.addWorksheet("Tournois");
  addRows(tournaments, [[...TOURNAMENT_COLUMNS]]);
  header(tournaments, 1, [32, 24, 12, 22, 12, 10, 14, 12, 12, 16, 14]);
  addRows(
    tournaments,
    view.rows.map((r) => [
      r.name,
      r.committee,
      r.date,
      r.phase ? `${r.status} (${r.phase})` : r.status,
      r.nationalQualifier,
      r.teams,
      r.participants,
      r.presenceRate,
      r.girlsShare,
      r.licencesUfopass,
      r.returningShare,
    ]),
  );
  addRows(tournaments, [[], [ROWS_NOTE]]);

  const cities = wb.addWorksheet("Communes");
  addRows(cities, [[...CITY_COLUMNS]]);
  header(cities, 1, [28, 12, 14]);
  addRows(
    cities,
    view.cities.map((c) => [c.city, c.postalCode, c.players]),
  );
  return wb;
}

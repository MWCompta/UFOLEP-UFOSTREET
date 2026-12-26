/**
 * Export Excel du tableau de bord de saison (spec module 6c § 6.3) : feuilles « Totaux »,
 * « Tournois » et « Communes ». Aucune donnée nominative : seuls des totaux de la vue sont écrits.
 * Fabriqué dans le navigateur (`ExcelJS` build navigateur chargé à la demande, sauf si l'appelant —
 * les tests — en fournit un). Toute chaîne est écrite en cellule texte (aucune formule).
 */
import type ExcelJSType from "exceljs";
import { addBrandTitle, styleHeaderRow, type ExcelBrand } from "@/lib/excel/brand";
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

/** Haut de feuille (logos et titre) puis ligne d'en-têtes de colonnes, volets figés dessous. */
function header(
  wb: ExcelJSType.Workbook,
  sheet: ExcelJSType.Worksheet,
  brand: ExcelBrand | null,
  title: string,
  labels: string[],
  widths: number[],
): void {
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });
  addBrandTitle(wb, sheet, brand, title);
  addRows(sheet, [labels]);
  const row = sheet.lastRow!;
  styleHeaderRow(row);
  sheet.views = [{ state: "frozen", ySplit: row.number }];
}

const section = (title: string, figures: Figure[]): Cell[][] => [[title], ...figures.map((f) => [f.label, f.value])];

export async function seasonWorkbook(
  view: SeasonView,
  options: { season: string; scope: string; excel?: ExcelJS },
  brand: ExcelBrand | null = null,
): Promise<ExcelJSType.Workbook> {
  const ExcelJS = options.excel ?? (await loadExcelJs());
  const wb = new ExcelJS.Workbook();
  wb.creator = "UFO Street League";
  const title = `Saison ${options.season} – ${options.scope}`;

  const totals = wb.addWorksheet("Totaux");
  header(wb, totals, brand, title, ["Indicateur", "Valeur"], [40, 20]);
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
  header(wb, tournaments, brand, title, [...TOURNAMENT_COLUMNS], [32, 24, 12, 22, 12, 10, 14, 12, 12, 16, 14]);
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
  header(wb, cities, brand, title, [...CITY_COLUMNS], [28, 12, 14]);
  addRows(
    cities,
    view.cities.map((c) => [c.city, c.postalCode, c.players]),
  );
  return wb;
}

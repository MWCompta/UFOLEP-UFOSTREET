import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { parseTemplateRows, TEMPLATE_COLUMNS, TEMPLATE_SHEET } from "@/lib/registration/excel-template";
import { buildTemplateWorkbook, columnLetter } from "@/lib/registration/excel-template-workbook";

const categories = [
  { id: "c-1", label: "11-14 ans" },
  { id: "c-2", label: "15-17 ans" },
];

/** Écrit le classeur puis le relit, comme le navigateur de l'utilisateur·rice. */
async function roundTrip(fill?: (sheet: ExcelJS.Worksheet) => void) {
  const wb = buildTemplateWorkbook(ExcelJS, categories.map((c) => c.label));
  const sheet = wb.getWorksheet(TEMPLATE_SHEET)!;
  fill?.(sheet);
  const reread = new ExcelJS.Workbook();
  await reread.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  return reread.getWorksheet(TEMPLATE_SHEET)!;
}

function rowsOf(sheet: ExcelJS.Worksheet): unknown[][] {
  const rows: unknown[][] = [];
  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    rows.push(TEMPLATE_COLUMNS.map((_, c) => row.getCell(c + 1).value));
  }
  return rows;
}

const col = (key: string) => TEMPLATE_COLUMNS.findIndex((c) => c.key === key) + 1;

describe("classeur du modèle", () => {
  it("bandeau fusionné, en-têtes en ligne 2, volets figés sous les en-têtes, aucune donnée", async () => {
    const sheet = await roundTrip();
    expect(sheet.getCell("A1").value).toBe("ÉQUIPE : à recopier sur chaque ligne d'une même équipe");
    expect(sheet.getCell(1, col("lastName")).value).toBe("JOUEUR·SE : une ligne par joueur·se");
    expect(sheet.getCell(2, col("referentFirstName")).value).toBe("Référent·e : prénom *");
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 2 });
    expect(parseTemplateRows(rowsOf(sheet), categories)).toEqual({ teams: [], errors: [] });
  });

  it("zone guidée encadrée, trait entre équipes et cases obligatoires signalées", async () => {
    const sheet = await roundTrip();
    expect(sheet.getCell(3, 1).border?.bottom?.style).toBe("thin");
    // Propriété présente à l'exécution mais absente des types publics d'exceljs.
    const { conditionalFormattings } = sheet as unknown as {
      conditionalFormattings: { rules: { formulae?: string[] }[] }[];
    };
    const formulas = conditionalFormattings.flatMap((cf) => cf.rules.flatMap((r) => r.formulae ?? []));
    expect(formulas).toContain('AND($A3<>"",$A3<>$A2)');
    expect(formulas).toContain(`AND($A3<>"",TRIM(${columnLetter(col("lastName") - 1)}3)="")`);
  });

  it("téléphone : format dédié et aide à la saisie ; un fichier rempli à deux équipes s'importe", async () => {
    const sheet = await roundTrip((s) => {
      const put = (r: number, values: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(values)) s.getCell(r, col(key)).value = value as ExcelJS.CellValue;
      };
      const player = { birthDate: "12/05/2014", street: "rue des Lilas", postalCode: "54000", city: "Nancy" };
      put(3, {
        teamName: "Les Lions",
        category: "11-14 ans",
        referentName: "Durand",
        referentFirstName: "Sam",
        referentEmail: "sam@example.org",
        referentPhone: 612345678,
        lastName: "Martin",
        firstName: "Lina",
        ...player,
      });
      put(4, { teamName: "Les Lions", lastName: "Martin", firstName: "Léo", ...player });
      put(5, {
        teamName: "Les Ours",
        category: "15-17 ans",
        referentName: "Petit",
        referentFirstName: "Noa",
        referentEmail: "noa@example.org",
        lastName: "Roux",
        firstName: "Eli",
        ...player,
      });
    });
    const phone = sheet.getCell(3, col("referentPhone"));
    expect(phone.numFmt).toBe("0# ## ## ## ##");
    expect(phone.dataValidation?.prompt).toContain("10 chiffres");
    const { teams, errors } = parseTemplateRows(rowsOf(sheet), categories);
    expect(errors).toEqual([]);
    expect(teams.map((t) => [t.name, t.referentName, t.referentPhone, t.players.length])).toEqual([
      ["Les Lions", "Sam Durand", "0612345678", 2],
      ["Les Ours", "Noa Petit", "", 1],
    ]);
  });
});

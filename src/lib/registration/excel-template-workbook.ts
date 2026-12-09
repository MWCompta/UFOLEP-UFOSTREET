import type ExcelJSType from "exceljs";
import {
  blankTemplateRows,
  INSTRUCTIONS_SHEET,
  LISTS_SHEET,
  PHONE_NUMBER_FORMAT,
  TEMPLATE_COLUMNS,
  TEMPLATE_INSTRUCTIONS,
  TEMPLATE_SHEET,
  TEMPLATE_VALIDATED_ROWS,
} from "@/lib/registration/excel-template";

/** Colonne Excel (A, B, … Z, AA …) d'un index à partir de 0. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Lignes encadrées et colorées pour guider la saisie (au-delà, la saisie reste possible). */
const GUIDED_ROWS = 400;
/** Première ligne de données (ligne 1 : bandeau Équipe / Joueur·se ; ligne 2 : en-têtes). */
const FIRST_DATA_ROW = 3;

const COLORS = {
  team: { header: "FFF4B183", band: "FFFBE5D6", zone: "FFFEF6F0" },
  player: { header: "FF9DC3E6", band: "FFDEEBF7", zone: "FFF3F8FC" },
} as const;
const GRID = { style: "thin", color: { argb: "FFBFBFBF" } } as const;

/**
 * Classeur du modèle VIERGE (bandeau, en-têtes, zone guidée, listes déroulantes, consignes ;
 * aucune donnée d'équipe). `ExcelJS` est passé par l'appelant : build navigateur dans l'appli.
 */
export function buildTemplateWorkbook(ExcelJS: typeof ExcelJSType, categoryLabels: string[]) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet(TEMPLATE_SHEET, {
    views: [{ state: "frozen", ySplit: 2 }],
  });
  const instructions = wb.addWorksheet(INSTRUCTIONS_SHEET);
  const lists = wb.addWorksheet(LISTS_SHEET, { state: "hidden" });

  const [banner, headers] = blankTemplateRows();
  sheet.addRow(banner);
  sheet.addRow(headers);
  const last = TEMPLATE_COLUMNS.length;
  const lastLetter = columnLetter(last - 1);
  const firstPlayer = TEMPLATE_COLUMNS.findIndex((c) => c.group === "player");
  // Bandeau : un bloc fusionné par groupe de colonnes.
  sheet.mergeCells(1, 1, 1, firstPlayer);
  sheet.mergeCells(1, firstPlayer + 1, 1, last);
  sheet.getRow(1).height = 22;
  sheet.getRow(2).height = 45;
  const endRow = FIRST_DATA_ROW + GUIDED_ROWS - 1;

  TEMPLATE_COLUMNS.forEach((c, i) => {
    const column = sheet.getColumn(i + 1);
    const colors = COLORS[c.group];
    column.width = c.width;
    // Texte : conserve les zéros initiaux (code postal, licence) et les dates saisies.
    if (c.text) column.numFmt = "@";
    if (c.key === "referentPhone") column.numFmt = PHONE_NUMBER_FORMAT;
    const bannerCell = sheet.getCell(1, i + 1);
    bannerCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: colors.header },
    };
    bannerCell.font = { bold: true, size: 12 };
    bannerCell.alignment = {
      vertical: "middle",
      horizontal: "left",
      indent: 1,
    };
    const headerCell = sheet.getCell(2, i + 1);
    headerCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: colors.band },
    };
    headerCell.font = { bold: true };
    headerCell.alignment = { wrapText: true, vertical: "middle" };
    headerCell.border = {
      top: GRID,
      left: GRID,
      right: GRID,
      bottom: { style: "medium", color: { argb: "FF595959" } },
    };
    // Zone guidée : cases encadrées, teinte de leur groupe.
    for (let r = FIRST_DATA_ROW; r <= endRow; r++) {
      const cell = sheet.getCell(r, i + 1);
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: colors.zone },
      };
      cell.border = { top: GRID, left: GRID, right: GRID, bottom: GRID };
    }
  });
  // Séparation entre colonnes équipe et colonnes joueur·se.
  for (let r = 1; r <= endRow; r++) {
    const cell = sheet.getCell(r, firstPlayer + 1);
    cell.border = {
      ...cell.border,
      left: { style: "medium", color: { argb: "FF595959" } },
    };
  }

  const ref = `A${FIRST_DATA_ROW}:${lastLetter}${endRow}`;
  const rules: Parameters<typeof sheet.addConditionalFormatting>[0]["rules"] = [
    // Trait au-dessus de la première ligne de chaque nouvelle équipe.
    {
      type: "expression",
      priority: 1,
      formulae: [`AND($A${FIRST_DATA_ROW}<>"",$A${FIRST_DATA_ROW}<>$A${FIRST_DATA_ROW - 1})`],
      style: {
        border: { top: { style: "thin", color: { argb: "FF1F3864" } } },
      },
    },
  ];
  sheet.addConditionalFormatting({ ref, rules });
  // Case obligatoire oubliée (ligne commencée) : en rouge. Les colonnes équipe ne sont
  // exigées que sur la première ligne de l'équipe (vides ensuite = reprises).
  TEMPLATE_COLUMNS.forEach((c, i) => {
    if (!c.required || c.key === "teamName") return;
    const letter = columnLetter(i);
    const r = FIRST_DATA_ROW;
    const started = `$A${r}<>""`;
    const firstOfTeam = `$A${r}<>$A${r - 1}`;
    const empty = `TRIM(${letter}${r})=""`;
    sheet.addConditionalFormatting({
      ref: `${letter}${r}:${letter}${endRow}`,
      rules: [
        {
          type: "expression",
          priority: 2,
          formulae: [c.group === "team" ? `AND(${started},${firstOfTeam},${empty})` : `AND(${started},${empty})`],
          style: {
            fill: {
              type: "pattern",
              pattern: "solid",
              bgColor: { argb: "FFF8CBAD" },
            },
          },
        },
      ],
    });
  });

  const phone = TEMPLATE_COLUMNS.findIndex((c) => c.key === "referentPhone");
  for (let r = FIRST_DATA_ROW; r <= TEMPLATE_VALIDATED_ROWS + FIRST_DATA_ROW - 1; r++) {
    sheet.getCell(r, phone + 1).dataValidation = {
      type: "custom",
      allowBlank: true,
      formulae: ["TRUE"],
      showInputMessage: true,
      promptTitle: "Téléphone",
      prompt: "Tapez les 10 chiffres, par exemple 0612345678 : ils s'affichent 06 12 34 56 78.",
    };
  }

  categoryLabels.forEach((label, i) => {
    lists.getCell(i + 1, 1).value = label;
  });

  TEMPLATE_COLUMNS.forEach((c, i) => {
    if (!c.list) return;
    let formulae: string[];
    if (c.list === "categories") {
      if (categoryLabels.length === 0) return;
      formulae = [`${LISTS_SHEET}!$A$1:$A$${categoryLabels.length}`];
    } else {
      formulae = [`"${c.list.join(",")}"`];
    }
    const letter = columnLetter(i);
    for (let r = FIRST_DATA_ROW; r <= TEMPLATE_VALIDATED_ROWS + FIRST_DATA_ROW - 1; r++) {
      sheet.getCell(`${letter}${r}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae,
        showErrorMessage: true,
        errorTitle: "Valeur non proposée",
        error: "Choisissez une valeur dans la liste.",
      };
    }
  });

  instructions.getColumn(1).width = 110;
  TEMPLATE_INSTRUCTIONS.forEach((line, i) => {
    const cell = instructions.getCell(i + 1, 1);
    cell.value = line;
    cell.alignment = { wrapText: true, vertical: "top" };
    if (i === 0) cell.font = { bold: true, size: 14 };
  });

  return wb;
}

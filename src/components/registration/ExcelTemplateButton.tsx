"use client";

import { useState } from "react";
import { loadExcelJs } from "@/lib/registration/load-exceljs";
import { Button } from "@/components/ui/Button";
import {
  blankTemplateRows,
  INSTRUCTIONS_SHEET,
  LISTS_SHEET,
  TEMPLATE_COLUMNS,
  TEMPLATE_INSTRUCTIONS,
  TEMPLATE_SHEET,
  TEMPLATE_VALIDATED_ROWS,
} from "@/lib/registration/excel-template";

/** Colonne Excel (A, B, … Z, AA …) d'un index à partir de 0. */
function columnLetter(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/**
 * Télécharge le modèle Excel VIERGE (en-têtes, listes déroulantes, consignes ; aucune donnée
 * d'équipe). Généré dans le navigateur : exceljs n'est jamais chargé côté serveur.
 */
export function ExcelTemplateButton({ categoryLabels }: { categoryLabels: string[] }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      const ExcelJS = await loadExcelJs();
      const wb = new ExcelJS.Workbook();
      const sheet = wb.addWorksheet(TEMPLATE_SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
      const instructions = wb.addWorksheet(INSTRUCTIONS_SHEET);
      const lists = wb.addWorksheet(LISTS_SHEET, { state: "hidden" });

      sheet.addRow(blankTemplateRows()[0]);
      sheet.getRow(1).font = { bold: true };
      TEMPLATE_COLUMNS.forEach((c, i) => {
        const column = sheet.getColumn(i + 1);
        column.width = c.width;
        // Texte : conserve les zéros initiaux (code postal, téléphone, licence) et les dates saisies.
        if (c.text) column.numFmt = "@";
        sheet.getCell(1, i + 1).fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: c.group === "team" ? "FFFDE9D9" : "FFDCE6F1" },
        };
      });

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
        for (let r = 2; r <= TEMPLATE_VALIDATED_ROWS + 1; r++) {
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

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "modele-inscription-equipes.xlsx";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="secondary" onClick={download} disabled={busy} className="w-fit">
        {busy ? "Préparation…" : "Télécharger le modèle Excel vierge"}
      </Button>
      {failed && (
        <p role="alert" className="text-sm">
          Le modèle n&apos;a pas pu être généré, réessayez.
        </p>
      )}
    </div>
  );
}

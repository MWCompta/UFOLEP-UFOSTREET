"use client";

import { useState } from "react";
import { loadExcelJs } from "@/lib/registration/load-exceljs";
import { Button } from "@/components/ui/Button";
import { buildTemplateWorkbook } from "@/lib/registration/excel-template-workbook";

/**
 * Télécharge le modèle Excel VIERGE (aucune donnée d'équipe). Généré dans le navigateur : exceljs n'est jamais chargé côté serveur.
 */
export function ExcelTemplateButton({ categoryLabels }: { categoryLabels: string[] }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      const wb = buildTemplateWorkbook(await loadExcelJs(), categoryLabels);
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

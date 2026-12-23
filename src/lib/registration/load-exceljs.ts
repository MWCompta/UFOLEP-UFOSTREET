import type ExcelJSType from "exceljs";

/** exceljs (build navigateur, jamais chargé côté serveur) : à appeler depuis un gestionnaire d'événement. */
export async function loadExcelJs(): Promise<typeof ExcelJSType> {
  const mod = (await import("exceljs/dist/exceljs.min.js")) as unknown as { default?: typeof ExcelJSType };
  return mod.default ?? (mod as unknown as typeof ExcelJSType);
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Télécharge un classeur (navigateur). */
export async function downloadWorkbook(wb: ExcelJSType.Workbook, fileName: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: XLSX_MIME }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName.endsWith(".xlsx") ? fileName : `${fileName}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

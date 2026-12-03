import type ExcelJSType from "exceljs";

/** exceljs (build navigateur, jamais chargé côté serveur) : à appeler depuis un gestionnaire d'événement. */
export async function loadExcelJs(): Promise<typeof ExcelJSType> {
  const mod = (await import("exceljs/dist/exceljs.min.js")) as unknown as { default?: typeof ExcelJSType };
  return mod.default ?? (mod as unknown as typeof ExcelJSType);
}

"use client";

import dynamic from "next/dynamic";

// ssr: false : ces composants (et exceljs) n'existent que dans le navigateur.
export const ExcelTemplateButton = dynamic(
  () => import("./ExcelTemplateButton").then((m) => m.ExcelTemplateButton),
  { ssr: false },
);
export const ExcelImport = dynamic(() => import("./ExcelImport").then((m) => m.ExcelImport), { ssr: false });

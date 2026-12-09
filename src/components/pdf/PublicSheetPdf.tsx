"use client";

import dynamic from "next/dynamic";

// ssr: false : ces boutons (et pdfmake) n'existent que dans le navigateur ; rien n'est compilé pour le serveur.
export const TeamSheetPdf = dynamic(() => import("./PublicSheetPdfButtons").then((m) => m.TeamSheetPdf), {
  ssr: false,
});
export const WorkshopSheetPdf = dynamic(() => import("./PublicSheetPdfButtons").then((m) => m.WorkshopSheetPdf), {
  ssr: false,
});

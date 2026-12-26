import type { TDocumentDefinitions } from "pdfmake/interfaces";
import { withoutStructureLogo } from "./common";

/** Ce que `downloadPdf` utilise de pdfmake (remplaçable dans les tests). */
type PdfMakeLike = { createPdf(doc: TDocumentDefinitions): { download(fileName: string): Promise<unknown> } };

/**
 * Construit et télécharge un PDF. Si la génération échoue alors que le document charge le logo
 * de la structure (fichier supprimé, 404, image illisible), le document est reconstruit et
 * regénéré une fois sans ce logo : le PDF sort quand même. Toute autre erreur remonte.
 * `build` est rappelé pour le second essai : pdfmake annote le document en place.
 */
export async function downloadPdf(
  pdfMake: PdfMakeLike,
  build: () => TDocumentDefinitions | Promise<TDocumentDefinitions>,
  fileName: string,
): Promise<void> {
  const doc = await build();
  try {
    await pdfMake.createPdf(doc).download(fileName);
  } catch (e) {
    if (!doc.images || !("structure" in doc.images)) throw e;
    console.warn("PDF : logo de la structure illisible, document regénéré sans lui", e);
    await pdfMake.createPdf(withoutStructureLogo(await build())).download(fileName);
  }
}

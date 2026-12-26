import { POSTER_MAX_HEIGHT, preparePosterImage } from "@/lib/visuals/prepare";

// Plafond de largeur du rendu intermédiaire (PDF très large) pour ne pas créer un canvas démesuré.
const RENDER_MAX_WIDTH = 4096;

/**
 * Rend la page 1 d'une affiche PDF en WebP (≤ 1 600 px de haut, ≤ 1 Mo), dans le navigateur.
 * pdfjs-dist n'est chargé qu'ici, à la demande : il n'entre ni dans le bundle serveur ni dans
 * les pages publiques. PDF protégé par mot de passe, corrompu ou illisible → Error("PDF_UNREADABLE").
 */
export async function renderPdfFirstPage(file: File): Promise<Blob> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    // Worker servi depuis le paquet (méthode documentée par pdfjs pour les bundlers). Build « legacy »
    // (avec polyfills) : la build moderne exige des API récentes absentes de Safari/iOS plus anciens.
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).href;
  }

  let png: Blob;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise; // mot de passe requis → PasswordException (pas de onPassword)
    const page = await pdf.getPage(1); // seule la page 1 est chargée et rendue
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(POSTER_MAX_HEIGHT / base.height, RENDER_MAX_WIDTH / base.width);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;
    png = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/png"),
    );
  } catch (cause) {
    throw new Error("PDF_UNREADABLE", { cause });
  } finally {
    void task.destroy();
  }
  return preparePosterImage(png);
}

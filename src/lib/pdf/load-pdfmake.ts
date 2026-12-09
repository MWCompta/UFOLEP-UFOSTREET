import type * as PdfMakeModule from "pdfmake/build/pdfmake";
import { PDF_FONT_DIR, pdfFonts } from "./fonts";

/** Instance pdfmake (build navigateur) avec les réglages d'URL non déclarés par @types/pdfmake. */
export type PdfMake = typeof PdfMakeModule & {
  setUrlAccessPolicy(callback: (url: string) => boolean): void;
  setUrlResourceCaching(enabled: boolean): void;
};

let loading: Promise<PdfMake> | null = null;

/**
 * pdfmake (build navigateur, jamais chargé côté serveur) : à appeler depuis un
 * gestionnaire d'événement. Chargé une fois, dans un chunk séparé ; polices
 * auto-hébergées téléchargées seulement depuis l'origine de la page.
 */
export function loadPdfMake(): Promise<PdfMake> {
  loading ??= (async () => {
    const mod = (await import("pdfmake/build/pdfmake.min.js")) as unknown as { default?: PdfMake };
    const pdfMake = mod.default ?? (mod as unknown as PdfMake);
    const origin = window.location.origin;
    pdfMake.setFonts(pdfFonts(origin));
    pdfMake.setUrlAccessPolicy((url) => url.startsWith(`${origin}${PDF_FONT_DIR}`));
    pdfMake.setUrlResourceCaching(true);
    return pdfMake;
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

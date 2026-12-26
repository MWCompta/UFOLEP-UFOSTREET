import type * as PdfMakeModule from "pdfmake/build/pdfmake";
import { PDF_FONT_DIR, pdfFonts } from "./fonts";

/** Instance pdfmake (build navigateur) avec les réglages d'URL non déclarés par @types/pdfmake. */
export type PdfMake = typeof PdfMakeModule & {
  setUrlAccessPolicy(callback: (url: string) => boolean): void;
  setUrlResourceCaching(enabled: boolean): void;
};

let loading: Promise<PdfMake> | null = null;

/**
 * URL autorisée si, une fois normalisée (« .. », « %2e%2e » résolus), elle commence par l'un des
 * préfixes : un chemin `<id>/../..` écrit en base ne sort pas du dossier public des visuels.
 */
export function urlAllowed(allowed: readonly string[], url: string, base: string): boolean {
  let href: string;
  try {
    href = new URL(url, base).href;
  } catch {
    return false;
  }
  return allowed.some((prefix) => href.startsWith(prefix));
}

/**
 * pdfmake (build navigateur, jamais chargé côté serveur) : à appeler depuis un
 * gestionnaire d'événement. Chargé une fois, dans un chunk séparé ; seules
 * URL téléchargées : polices et logos auto-hébergés (origine de la page) et
 * visuels publics du tournoi (bucket `tournament-assets`, logo de structure).
 */
export function loadPdfMake(): Promise<PdfMake> {
  loading ??= (async () => {
    const mod = (await import("pdfmake/build/pdfmake.min.js")) as unknown as { default?: PdfMake };
    const pdfMake = mod.default ?? (mod as unknown as PdfMake);
    const origin = window.location.origin;
    pdfMake.setFonts(pdfFonts(origin));
    const allowed = [`${origin}${PDF_FONT_DIR}`, `${origin}/brand/`];
    // Même préfixe que `visualPublicUrl` (logo de la structure).
    const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (supabase) allowed.push(`${supabase}/storage/v1/object/public/tournament-assets/`);
    pdfMake.setUrlAccessPolicy((url) => urlAllowed(allowed, url, origin));
    pdfMake.setUrlResourceCaching(true);
    return pdfMake;
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

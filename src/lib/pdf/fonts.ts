import type { TFontDictionary } from "pdfmake/interfaces";
import { FONT_TEXT, FONT_TITLE } from "./common";

/**
 * Polices des PDF : TTF OFL auto-hébergés dans `public/fonts/pdf/` (licences
 * à côté). Les paquets @fontsource ne livrent que woff/woff2, sous-ensembles
 * par alphabet : pdfmake (fontkit) a besoin des fichiers TTF complets.
 * Inter pour le texte, Bebas Neue pour les titres (polices du thème par défaut).
 */
export const PDF_FONT_DIR = "/fonts/pdf/";

const INTER_REGULAR = `${PDF_FONT_DIR}Inter-Regular.ttf`;
const INTER_BOLD = `${PDF_FONT_DIR}Inter-Bold.ttf`;
const BEBAS = `${PDF_FONT_DIR}BebasNeue-Regular.ttf`;

/** Dictionnaire pdfmake, en URL absolues sur l'origine de la page (pas d'italique : la régulière sert). */
export function pdfFonts(origin: string): TFontDictionary {
  const url = (path: string) => `${origin}${path}`;
  return {
    [FONT_TEXT]: {
      normal: url(INTER_REGULAR),
      bold: url(INTER_BOLD),
      italics: url(INTER_REGULAR),
      bolditalics: url(INTER_BOLD),
    },
    [FONT_TITLE]: { normal: url(BEBAS), bold: url(BEBAS), italics: url(BEBAS), bolditalics: url(BEBAS) },
  };
}

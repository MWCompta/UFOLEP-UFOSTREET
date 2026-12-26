/**
 * Habillage des exports Excel (spec module 7 § 6.8) : rangée des trois logos comme le bandeau V3,
 * titre du document, ligne d'en-têtes en noir sur jaune. Fabriqué dans le navigateur.
 */
import type ExcelJSType from "exceljs";
import { BRAND } from "@/lib/brand/assets";

export type ExcelBrand = { ufolep: ArrayBuffer; ufolep54: ArrayBuffer; structure: ArrayBuffer | null };

type Picture = { extension: "png" | "jpeg"; width: number; height: number };

/** Type et taille (pixels) d'une image PNG ou JPEG ; null pour tout autre contenu (exceljs ne les lit pas). */
function pictureOf(buffer: ArrayBuffer): Picture | null {
  const view = new DataView(buffer);
  if (view.byteLength >= 24 && view.getUint32(0) === 0x89504e47) {
    return { extension: "png", width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  // JPEG : la taille est portée par le segment « début d'image » (C0 à CF, hors C4, C8 et CC).
  for (let i = 2; i + 9 <= view.byteLength && view.getUint8(i) === 0xff; i += 2 + view.getUint16(i + 2)) {
    const marker = view.getUint8(i + 1);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { extension: "jpeg", width: view.getUint16(i + 7), height: view.getUint16(i + 5) };
    }
  }
  return null;
}

async function fetchPicture(url: string): Promise<ArrayBuffer | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    return pictureOf(buffer) ? buffer : null;
  } catch (error) {
    console.error("logo Excel", url, error);
    return null;
  }
}

/**
 * Logos des exports, téléchargés par URL. Ne lève jamais : sans les logos UFOLEP, null (classeur sans
 * images) ; sans logo de structure lisible (PNG ou JPEG), `structure: null`.
 */
export async function loadExcelBrand(origin: string, structureLogoUrl?: string | null): Promise<ExcelBrand | null> {
  const [ufolep, ufolep54, structure] = await Promise.all([
    fetchPicture(`${origin}${BRAND.ufolep.color}`),
    fetchPicture(`${origin}${BRAND.ufolep54.color}`),
    structureLogoUrl ? fetchPicture(structureLogoUrl) : null,
  ]);
  return ufolep && ufolep54 ? { ufolep, ufolep54, structure } : null;
}

/** Police par défaut d'un classeur : sans nom ni taille, le tableur en substitue une autre. */
const FONT = { name: "Calibri", family: 2, size: 11 } as const;
/** Unités Excel d'un pixel. */
const EMU = 9525;
/** Ligne 1 : 48 points, soit 64 px. */
const ROW_POINTS = 48;
const ROW_PX = 64;
/** Largeur de la rangée de logos : celle du tableau, bornée pour rester visible à l'écran sans se chevaucher. */
const BANNER_PX = { min: 540, max: 960 } as const;
const MARGIN_PX = 4;

/** Largeur affichée d'une colonne (police par défaut : 7 px par caractère). */
const columnPx = (sheet: ExcelJSType.Worksheet, index: number) => Math.floor((sheet.getColumn(index + 1).width ?? 9.14) * 7) + 5;

/** Point d'ancrage à `x` pixels du bord gauche, image de `height` px centrée dans la ligne 1. */
function anchor(sheet: ExcelJSType.Worksheet, x: number, height: number) {
  let col = 0;
  let rest = x;
  while (rest >= columnPx(sheet, col)) rest -= columnPx(sheet, col++);
  // Ancre native (EMU) : la conversion d'une colonne fractionnaire par exceljs ignore la largeur réelle.
  return {
    nativeCol: col,
    nativeColOff: Math.round(rest * EMU),
    nativeRow: 0,
    nativeRowOff: Math.round(((ROW_PX - height) / 2) * EMU),
  };
}

/** Images déjà ajoutées à un classeur : un seul exemplaire par logo, partagé entre ses feuilles. */
const added = new WeakMap<ExcelJSType.Workbook, Map<ArrayBuffer, number>>();

function addLogos(wb: ExcelJSType.Workbook, sheet: ExcelJSType.Worksheet, brand: ExcelBrand): void {
  const ids = added.get(wb) ?? new Map<ArrayBuffer, number>();
  added.set(wb, ids);
  let table = 0;
  // `columns` et non `columnCount` : aucune cellule n'est encore écrite, seules les largeurs sont fixées.
  for (let i = 0; i < (sheet.columns?.length ?? 0); i++) table += columnPx(sheet, i);
  const banner = Math.min(Math.max(table, BANNER_PX.min), BANNER_PX.max);
  // Hauteurs du bandeau du site (40 et 50 px) ; structure plus grande, dans un cadre de 200 × 60.
  const logos = [
    { buffer: brand.ufolep, box: [200, 40], x: () => MARGIN_PX },
    { buffer: brand.ufolep54, box: [200, 50], x: (w: number) => banner - w - MARGIN_PX },
    { buffer: brand.structure, box: [200, 60], x: (w: number) => (banner - w) / 2 },
  ] as const;
  for (const { buffer, box, x } of logos) {
    const picture = buffer && pictureOf(buffer);
    if (!buffer || !picture) continue;
    const scale = Math.min(box[0] / picture.width, box[1] / picture.height);
    const width = Math.round(picture.width * scale);
    const height = Math.round(picture.height * scale);
    let id = ids.get(buffer);
    if (id === undefined) {
      id = wb.addImage({ buffer, extension: picture.extension });
      ids.set(buffer, id);
    }
    sheet.addImage(id, {
      tl: anchor(sheet, x(width), height) as unknown as ExcelJSType.Anchor,
      ext: { width, height },
      editAs: "oneCell",
    });
  }
}

/**
 * Haut d'une feuille : logos en ligne 1 (si `brand`), titre en ligne 2, ligne 3 vide. Les largeurs de
 * colonnes doivent déjà être fixées (placement des logos). Renvoie le numéro de la prochaine ligne.
 */
export function addBrandTitle(
  wb: ExcelJSType.Workbook,
  sheet: ExcelJSType.Worksheet,
  brand: ExcelBrand | null,
  title: string,
): number {
  if (brand) {
    sheet.getRow(1).height = ROW_POINTS;
    addLogos(wb, sheet, brand);
  }
  const cell = sheet.getCell(2, 1);
  cell.value = title;
  cell.numFmt = "@";
  cell.font = { ...FONT, bold: true, size: 14 };
  // La ligne 3 doit exister pour que la suite soit ajoutée en ligne 4.
  sheet.getRow(3);
  return 4;
}

const EDGE = { style: "thin", color: { argb: "FF111111" } } as const;

/** Ligne d'en-têtes de colonnes : noir gras sur jaune, bordure fine. */
export function styleHeaderRow(row: ExcelJSType.Row): void {
  row.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFD400" } };
    cell.font = { ...FONT, bold: true, color: { argb: "FF111111" } };
    cell.border = { top: EDGE, left: EDGE, bottom: EDGE, right: EDGE };
  });
}

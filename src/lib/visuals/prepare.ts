// Préparation des visuels dans le navigateur (aucun traitement d'image côté serveur) :
// vérification du fichier, réduction et conversion via canvas.

export const LOGO_MAX_WIDTH = 600;
export const POSTER_MAX_HEIGHT = 1600;
export const IMAGE_MAX_BYTES = 1048576;
export const POSTER_PDF_MAX_BYTES = 10485760;
/** Taille maximale d'une image choisie, avant décodage (une photo énorme peut bloquer un téléphone). */
export const IMAGE_INPUT_MAX_BYTES = 26214400;

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const POSTER_WEBP_QUALITY = 0.85;
const SHRINK_STEP = 0.8;
const MAX_SHRINK_STEPS = 12;

export type VisualInputCheck = { ok: true; source: "image" | "pdf" } | { ok: false; message: string };

/** Vérifie le type et la taille d'un fichier choisi, avant toute préparation. */
export function checkVisualInput(file: { type: string; size: number }, kind: "logo" | "poster"): VisualInputCheck {
  const refused =
    kind === "logo"
      ? "Format non accepté : choisissez une image PNG, JPEG ou WebP."
      : "Format non accepté : choisissez une image PNG, JPEG ou WebP, ou un PDF.";
  if (file.size <= 0) return { ok: false, message: "Le fichier est vide." };
  if (IMAGE_TYPES.has(file.type)) {
    if (file.size > IMAGE_INPUT_MAX_BYTES) {
      return { ok: false, message: "L'image dépasse 25 Mo : choisissez une image plus légère." };
    }
    return { ok: true, source: "image" };
  }
  if (kind === "poster" && file.type === "application/pdf") {
    if (file.size > POSTER_PDF_MAX_BYTES) return { ok: false, message: "Le PDF dépasse 10 Mo." };
    return { ok: true, source: "pdf" };
  }
  return { ok: false, message: refused };
}

/** Dimensions réduites pour tenir dans les bornes données (null = sans borne), sans jamais agrandir. */
export function fitWithin(
  w: number,
  h: number,
  maxW: number | null,
  maxH: number | null,
): { width: number; height: number } {
  const ratio = Math.min(1, maxW == null ? 1 : maxW / w, maxH == null ? 1 : maxH / h);
  return { width: Math.max(1, Math.round(w * ratio)), height: Math.max(1, Math.round(h * ratio)) };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("IMAGE_ENCODE_FAILED"))), type, quality);
  });
}

/** Dessine l'image aux dimensions données et l'encode. */
async function encodeImage(
  source: CanvasImageSource,
  width: number,
  height: number,
  type: string,
  quality?: number,
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("CANVAS_UNAVAILABLE");
  ctx.imageSmoothingQuality = "high";
  if (type === "image/jpeg") {
    // Le JPEG n'a pas de transparence : sans fond, les zones transparentes deviendraient noires.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(source, 0, 0, width, height);
  return canvasToBlob(canvas, type, quality);
}

/**
 * Encode, puis réduit par paliers de 0,8 tant que le résultat dépasse 1 Mo. Si le navigateur ne sait
 * pas produire `type` (toBlob rend alors un PNG, ex. WebP sur Safari), on bascule sur `fallbackType`.
 */
async function encodeUnderLimit(
  file: Blob,
  maxW: number | null,
  maxH: number | null,
  type: string,
  quality?: number,
  fallbackType?: string,
): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("IMAGE_UNREADABLE");
  }
  try {
    let { width, height } = fitWithin(bitmap.width, bitmap.height, maxW, maxH);
    for (let step = 0; step <= MAX_SHRINK_STEPS; step++) {
      let blob = await encodeImage(bitmap, width, height, type, quality);
      if (blob.type !== type && fallbackType) {
        type = fallbackType;
        fallbackType = undefined;
        blob = await encodeImage(bitmap, width, height, type, quality);
      }
      if (blob.size <= IMAGE_MAX_BYTES) return blob;
      ({ width, height } = fitWithin(width, height, Math.floor(width * SHRINK_STEP), null));
    }
    throw new Error("IMAGE_TOO_LARGE");
  } finally {
    bitmap.close();
  }
}

/** Logo de structure : PNG, ≤ 600 px de large, ≤ 1 Mo. */
export function prepareLogo(file: File): Promise<Blob> {
  return encodeUnderLimit(file, LOGO_MAX_WIDTH, null, "image/png");
}

/**
 * Affiche : WebP qualité 0,85, ≤ 1 600 px de haut, ≤ 1 Mo. Navigateur sans encodage WebP → JPEG
 * qualité 0,85 (voir `posterImageExtension` pour le chemin de stockage).
 */
export function preparePosterImage(file: File | Blob): Promise<Blob> {
  return encodeUnderLimit(file, null, POSTER_MAX_HEIGHT, "image/webp", POSTER_WEBP_QUALITY, "image/jpeg");
}

/** Extension de stockage d'une affiche préparée : "webp", ou "jpg" pour le repli JPEG. */
export function posterImageExtension(blob: Blob): "webp" | "jpg" {
  return blob.type === "image/jpeg" ? "jpg" : "webp";
}

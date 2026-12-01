export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/** Extension à utiliser pour ce fichier, ou null s'il est refusé (type ou taille). */
export function logoExtension(file: { type: string; size: number }): string | null {
  if (file.size <= 0 || file.size > LOGO_MAX_BYTES) return null;
  return Object.hasOwn(LOGO_TYPES, file.type) ? LOGO_TYPES[file.type] : null;
}

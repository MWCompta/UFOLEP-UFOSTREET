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

/** Vérifie la signature (octets magiques) du fichier selon son type déclaré. */
export function hasImageSignature(bytes: Uint8Array, type: string): boolean {
  const at = (offset: number, sig: number[]) => sig.every((b, i) => bytes[offset + i] === b);
  switch (type) {
    case "image/png":
      return at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
      return at(0, [0xff, 0xd8, 0xff]);
    case "image/webp":
      return at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]);
    default:
      return false;
  }
}

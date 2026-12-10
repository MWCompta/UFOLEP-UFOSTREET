export const SITE_PLAN_MAX_BYTES = 2 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** Extension à utiliser pour ce fichier, ou null s'il est refusé (type ou taille). */
export function sitePlanExtension(file: { type: string; size: number }): string | null {
  if (file.size <= 0 || file.size > SITE_PLAN_MAX_BYTES) return null;
  return Object.hasOwn(TYPES, file.type) ? TYPES[file.type] : null;
}

/** URL publique d'un fichier du bucket `tournament-assets`, ou null. */
export function sitePlanPublicUrl(base: string | undefined, path: string | null): string | null {
  return path && base ? `${base}/storage/v1/object/public/tournament-assets/${path}` : null;
}

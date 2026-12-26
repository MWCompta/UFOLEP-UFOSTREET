/** URL publique d'un visuel du tournoi (bucket `tournament-assets`), ou null. */
export function visualPublicUrl(base: string | undefined, path: string | null): string | null {
  return path && base ? `${base}/storage/v1/object/public/tournament-assets/${path}` : null;
}

export type VisualKind = "logo" | "poster-image" | "poster-pdf";
const FILE_PREFIX: Record<VisualKind, string> = {
  logo: "logo",
  "poster-image": "affiche",
  "poster-pdf": "affiche",
};
const FILE_EXT: Record<VisualKind, string> = { logo: "png", "poster-image": "webp", "poster-pdf": "pdf" };

/**
 * Chemin de stockage d'un visuel : `<tournoi>/logo-<now>.png`, `<tournoi>/affiche-<now>.webp|pdf`.
 * `ext` ne sert qu'à l'affiche image : "jpg" quand le navigateur n'a pas pu encoder en WebP.
 */
export function visualPath(tournamentId: string, kind: VisualKind, now: number, ext?: "webp" | "jpg"): string {
  const extension = kind === "poster-image" && ext ? ext : FILE_EXT[kind];
  return `${tournamentId}/${FILE_PREFIX[kind]}-${now}.${extension}`;
}

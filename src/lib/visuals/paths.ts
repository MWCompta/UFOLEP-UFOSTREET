/** URL publique d'un visuel du tournoi (bucket `tournament-assets`), ou null. */
export function visualPublicUrl(base: string | undefined, path: string | null): string | null {
  return path && base ? `${base}/storage/v1/object/public/tournament-assets/${path}` : null;
}

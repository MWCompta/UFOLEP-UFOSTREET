/**
 * Photo de repli d'un tournoi sans affiche (carte de l'accueil) : une des photos d'accueil du dispositif,
 * choisie de façon stable d'après l'identifiant (somme des codes de caractères modulo le nombre de photos).
 * Aucune photo : null.
 */
export function fallbackPhoto(tournamentId: string, heroImages: string[]): string | null {
  if (heroImages.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < tournamentId.length; i++) sum += tournamentId.charCodeAt(i);
  return heroImages[sum % heroImages.length];
}

/**
 * Écart entre l'horloge du navigateur et celle du serveur : le chrono se calcule
 * localement chaque seconde, mais sur l'heure du serveur (une horloge de téléphone
 * ou d'écran décalée de plusieurs minutes ne fausse pas le décompte).
 */

/**
 * Écart (ms) à ajouter à `Date.now()` pour obtenir l'heure du serveur : `serverNow`
 * est supposé lu au milieu de l'aller-retour [`requestStartedAt`, `responseAt`].
 */
export function serverOffsetMs(serverNow: string, requestStartedAt: number, responseAt: number): number {
  return Date.parse(serverNow) - (requestStartedAt + responseAt) / 2;
}

/** Heure du serveur d'après l'écart mesuré. */
export function nowFromServer(offsetMs: number): Date {
  return new Date(Date.now() + offsetMs);
}

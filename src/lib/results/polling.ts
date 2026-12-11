/**
 * Ordre des lectures de la table de marque (rafraîchissement toutes les 10 s et
 * après chaque action) : seule la réponse de la dernière lecture lancée est
 * appliquée, et une lecture périodique est sautée tant qu'une autre est en cours.
 */
export type RequestGate = {
  /** Nouvelle lecture : son numéro. */
  start(): number;
  /** Lecture terminée : vrai si sa réponse est la plus récente demandée (à appliquer). */
  finish(id: number): boolean;
  /** Au moins une lecture en cours. */
  busy(): boolean;
};

export function createRequestGate(): RequestGate {
  let last = 0;
  let pending = 0;
  return {
    start: () => {
      pending += 1;
      last += 1;
      return last;
    },
    finish: (id) => {
      pending = Math.max(0, pending - 1);
      return id === last;
    },
    busy: () => pending > 0,
  };
}

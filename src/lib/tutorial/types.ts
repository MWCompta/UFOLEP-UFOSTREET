/** Parcours du didacticiel ; mêmes valeurs que la contrainte de la table tutorial_views. */
export const TOUR_IDS = ["decouverte", "administration", "premier_tournoi"] as const;

export type TourId = (typeof TOUR_IDS)[number];

/** Logos et matières fixes du dispositif (dossier `public/brand/`). */
export const BRAND = {
  ufolep: { color: "/brand/ufolep-couleur.png", black: "/brand/ufolep-noir.png", white: "/brand/ufolep-blanc.png" },
  ufolep54: { color: "/brand/ufolep54-couleur.png", black: "/brand/ufolep54-noir.png", white: "/brand/ufolep54-blanc.png" },
  league: { white: "/brand/ufostreet-league-blanc.png", black: "/brand/ufostreet-league-noir.png" },
  ufostreet: { white: "/brand/ufostreet-blanc.png", black: "/brand/ufostreet-noir.png" },
  wall: "/brand/texture-mur.png",
  brush: "/brand/pinceau-jaune.png",
} as const;

/** Textes alternatifs des logos du bandeau. */
export const BRAND_ALT = {
  ufolep: "UFOLEP",
  ufolep54: "UFOLEP Meurthe-et-Moselle",
  structure: "Structure organisatrice",
} as const;

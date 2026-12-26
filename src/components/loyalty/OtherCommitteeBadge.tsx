import { OTHER_COMMITTEE_LABEL } from "@/lib/loyalty/badges";

/**
 * Badge « Autre département » (module 7, spec § 6.6) : étiquette noire bordée de jaune, épingle de
 * carte jaune, lettrage Bebas, légèrement inclinée ; rectangulaire, distincte des badges numérotés.
 * Aucune animation : identique à l'écran et à l'impression.
 */
export function OtherCommitteeBadge() {
  return (
    <svg
      role="img"
      aria-label={OTHER_COMMITTEE_LABEL}
      width={60}
      height={20}
      viewBox="0 0 60 20"
      className="tag-tilt inline-block shrink-0 align-middle"
    >
      <title>{OTHER_COMMITTEE_LABEL}</title>
      <rect x="1" y="1" width="58" height="18" fill="#111111" stroke="#FFD400" strokeWidth="2" />
      <path
        d="M10 4 a3.8 3.8 0 0 1 3.8 3.8 c0 2.8 -3.8 7.2 -3.8 7.2 s-3.8 -4.4 -3.8 -7.2 a3.8 3.8 0 0 1 3.8 -3.8 z"
        fill="#FFD400"
      />
      <circle cx="10" cy="7.8" r="1.4" fill="#111111" />
      <text
        x="37.5"
        y="14.5"
        textAnchor="middle"
        textLength="37"
        lengthAdjust="spacingAndGlyphs"
        fontFamily="Bebas Neue, Impact, sans-serif"
        fontSize="12"
        fill="#FFD400"
      >
        AUTRE DÉP.
      </text>
    </svg>
  );
}

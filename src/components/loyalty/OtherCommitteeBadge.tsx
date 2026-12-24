import { OTHER_COMMITTEE_LABEL } from "@/lib/loyalty/badges";

/**
 * Badge « Autre département » (module 6c, spec § 6.5) : discret, petite pastille au contour avec un
 * repère de carte et un trajet en pointillés, de forme différente des badges de nombre ronds.
 */
export function OtherCommitteeBadge() {
  return (
    <svg
      role="img"
      aria-label={OTHER_COMMITTEE_LABEL}
      width={30}
      height={18}
      viewBox="0 0 30 18"
      className="inline-block shrink-0 align-middle"
    >
      <title>{OTHER_COMMITTEE_LABEL}</title>
      <rect x="0.75" y="0.75" width="28.5" height="16.5" rx="8.25" fill="none" stroke="#0F766E" strokeWidth="1.5" />
      <path d="M6.5 13.5 Q12 12 14 8.5" fill="none" stroke="#0F766E" strokeWidth="1.2" strokeDasharray="1.4 1.4" />
      <path
        d="M20 3.2 a3.6 3.6 0 0 1 3.6 3.6 c0 2.6 -3.6 6.6 -3.6 6.6 s-3.6 -4 -3.6 -6.6 a3.6 3.6 0 0 1 3.6 -3.6 z"
        fill="#0F766E"
      />
      <circle cx="20" cy="6.8" r="1.3" fill="#FFFFFF" />
      <circle cx="6.5" cy="13.5" r="1.4" fill="#0F766E" />
    </svg>
  );
}

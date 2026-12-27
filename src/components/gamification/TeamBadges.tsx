import { LoyaltyBadge } from "@/components/loyalty/LoyaltyBadge";
import { loyaltyTier, type LoyaltyTier } from "@/lib/loyalty/badges";

/** Paliers des badges d'une équipe (participations passées de ses joueur·ses), du plus haut au plus bas. */
export function badgeTiers(previous: number[]): LoyaltyTier[] {
  return previous
    .map(loyaltyTier)
    .filter((tier) => tier !== null)
    .sort((a, b) => b - a);
}

/**
 * Badges de fidélité d'une équipe, sans aucun nom (spec module 8 § 4). En liste : petits, fixes,
 * empilés sur une seule ligne ; sur la page de l'équipe : taille normale, animés.
 */
export function TeamBadges({ previous, size }: { previous: number[]; size: "list" | "page" }) {
  const tiers = badgeTiers(previous);
  if (tiers.length === 0) return null;
  const list = size === "list";
  return (
    <span
      role="group"
      aria-label={`${tiers.length} ${tiers.length > 1 ? "badges" : "badge"} de fidélité`}
      className={`inline-flex items-center align-middle ${list ? "flex-nowrap" : "flex-wrap gap-2"}`}
    >
      {tiers.map((tier, i) => (
        <span key={i} className={`inline-flex ${list && i > 0 ? "-ml-1.5" : ""}`}>
          {list ? <LoyaltyBadge tier={tier} size={18} still /> : <LoyaltyBadge tier={tier} />}
        </span>
      ))}
    </span>
  );
}

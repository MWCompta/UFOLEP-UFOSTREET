import { useId } from "react";
import { hasLoyaltyBadge, loyaltyLabel, loyaltyTier, type LoyaltyTier, type PlayerBadge } from "@/lib/loyalty/badges";
import { OtherCommitteeBadge } from "./OtherCommitteeBadge";

/**
 * Badges de nombre (module 6c, spec § 6.5) : neuf dessins SVG de plus en plus travaillés, chiffre au
 * centre. 1-2 bronze, 3-4 argent, 5 or, puis bleu nuit (7), violet à rayons (10), grenat à rayons et
 * étoiles (15), noir et or rayonnant (20). Taille fixe en pixels : ne déforme pas les lignes à 390 px.
 */

type Look = {
  /** Dégradé du disque, du haut vers le bas. */
  fill: [string, string];
  ring: string;
  text: string;
  /** Bord festonné (nombre de festons), sinon disque lisse. */
  scallops?: number;
  /** Anneau intérieur : plein ou pointillé. */
  inner?: "solid" | "dashed";
  /** Rayons derrière le disque : nombre et couleur. */
  rays?: { count: number; color: string };
  /** Étoiles au-dessus du chiffre. */
  stars?: number;
};

const LOOKS: Record<LoyaltyTier, Look> = {
  1: { fill: ["#F3E3D3", "#E2C4A6"], ring: "#A0703F", text: "#4A2E12" },
  2: { fill: ["#E0A36B", "#B8753A"], ring: "#6E4119", text: "#FFFFFF", inner: "solid" },
  3: { fill: ["#EEF1F4", "#BCC5CE"], ring: "#5E6873", text: "#1F2933", inner: "solid" },
  4: { fill: ["#F4F6F8", "#A9B4BF"], ring: "#4B5563", text: "#1F2933", inner: "dashed", scallops: 16 },
  5: { fill: ["#FBE08A", "#D4A017"], ring: "#7A5A0C", text: "#3D2B00", inner: "solid", scallops: 18 },
  7: { fill: ["#4F8DF7", "#1E3A8A"], ring: "#F2C14E", text: "#FFFFFF", inner: "dashed", scallops: 20 },
  10: {
    fill: ["#B57BF7", "#5B21B6"],
    ring: "#F2C14E",
    text: "#FFFFFF",
    inner: "solid",
    scallops: 20,
    rays: { count: 12, color: "#E8B93A" },
    stars: 1,
  },
  15: {
    fill: ["#F7607A", "#8B1033"],
    ring: "#F6D06A",
    text: "#FFFFFF",
    inner: "dashed",
    scallops: 24,
    rays: { count: 16, color: "#F2C14E" },
    stars: 2,
  },
  20: {
    fill: ["#374151", "#0B0F19"],
    ring: "#F6D06A",
    text: "#F9D776",
    inner: "solid",
    scallops: 28,
    rays: { count: 24, color: "#F6C744" },
    stars: 3,
  },
};

const C = 20;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Points d'un polygone alterné (étoile, festons, rayons) centré en (cx, cy). */
function starPoints(cx: number, cy: number, spikes: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < spikes * 2; i++) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI * i) / spikes - Math.PI / 2;
    pts.push(`${r2(cx + radius * Math.cos(angle))},${r2(cy + radius * Math.sin(angle))}`);
  }
  return pts.join(" ");
}

export function LoyaltyBadge({ tier, size = 28 }: { tier: LoyaltyTier; size?: number }) {
  const look = LOOKS[tier];
  const label = loyaltyLabel(tier);
  // Identifiant unique par badge (plusieurs badges du même palier sur une page) ; « : » de useId
  // retirés pour rester sûr dans url(#…).
  const gradient = `loyalty-fill-${tier}-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  // Disque plus petit quand des rayons l'entourent.
  const disc = look.rays ? 15.8 : 18.5;
  const starY = look.stars ? 10.6 : 0;
  const starXs = look.stars === 3 ? [16, 20, 24] : look.stars === 2 ? [18, 22] : look.stars === 1 ? [20] : [];
  const textY = look.stars ? 23.2 : 20.5;
  const fontSize = tier >= 10 ? 12.5 : 15;
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox="0 0 40 40"
      className="inline-block shrink-0 align-middle"
    >
      <title>{label}</title>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={look.fill[0]} />
          <stop offset="1" stopColor={look.fill[1]} />
        </linearGradient>
      </defs>
      {look.rays && (
        <polygon points={starPoints(C, C, look.rays.count, 19.9, disc + 0.3)} fill={look.rays.color} />
      )}
      {look.scallops ? (
        <polygon
          points={starPoints(C, C, look.scallops, disc, disc - 1.4)}
          fill={`url(#${gradient})`}
          stroke={look.ring}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      ) : (
        <circle cx={C} cy={C} r={disc} fill={`url(#${gradient})`} stroke={look.ring} strokeWidth={tier === 1 ? 1.4 : 2} />
      )}
      {look.inner && (
        <circle
          cx={C}
          cy={C}
          r={disc - 4}
          fill="none"
          stroke={look.ring}
          strokeWidth={1}
          strokeDasharray={look.inner === "dashed" ? "2 1.6" : undefined}
          opacity={0.85}
        />
      )}
      {starXs.map((x) => (
        <polygon key={x} points={starPoints(x, starY, 5, 2.1, 0.9)} fill={look.ring} />
      ))}
      <text
        x={C}
        y={textY}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={fontSize}
        fontWeight={800}
        fontFamily="system-ui, sans-serif"
        fill={look.text}
      >
        {tier}
      </text>
    </svg>
  );
}

/** Badges d'un·e joueur·se (nombre puis autre département) ; rien sans badge. */
export function PlayerLoyaltyBadges({ badge }: { badge: PlayerBadge | undefined }) {
  if (!badge || !hasLoyaltyBadge(badge)) return null;
  const tier = loyaltyTier(badge.previous);
  return (
    <span className="inline-flex shrink-0 items-center gap-1 align-middle">
      {tier !== null && <LoyaltyBadge tier={tier} />}
      {badge.otherCommittee && <OtherCommitteeBadge />}
    </span>
  );
}

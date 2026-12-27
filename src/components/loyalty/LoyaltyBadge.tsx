import { useId } from "react";
import { hasLoyaltyBadge, loyaltyLabel, loyaltyTier, type LoyaltyTier, type PlayerBadge } from "@/lib/loyalty/badges";
import { OtherCommitteeBadge } from "./OtherCommitteeBadge";

/**
 * Badges de nombre aux couleurs UFOSTREET (module 7, spec § 6.6 ; dessin validé :
 * `docs/superpowers/specs/module-7-maquettes/Badge.dc.html`). Noir, jaune, rouge, chiffre en Bebas,
 * étiquette inclinée « UFOSTREET ». Progression : rond (1-2) → hexagone (3-5, or au 5) → étoile à
 * 12 branches qui tourne (7) → soleil (10) ; à partir du 3, étoiles sur une orbite inclinée qui passent
 * devant puis derrière le badge (moitié arrière découpée, sous le badge et plus pâle).
 *
 * Deux SVG : l'animé pour l'écran, le fixe (aucune animation rendue, étoiles posées sur leur orbite)
 * pour l'impression et les appareils réglés pour réduire les animations — les mouvements SMIL ne
 * s'arrêtent pas par une règle CSS. Taille fixe en pixels (28 px dans les listes).
 */

const BLACK = "#111111";
const YELLOW = "#FFD400";
const RED = "#E4002B";
const WHITE = "#FFFFFF";

type Orbit = {
  count: number;
  rx: number;
  ry: number;
  /** Inclinaison de l'orbite, en degrés. */
  tilt: number;
  /** Durée d'un tour, en secondes. */
  dur: number;
  reverse: boolean;
  starR: number;
  fills: string[];
};

const TRICOLOR = [YELLOW, RED, WHITE];
const mainOrbit = (count: number, dur: number, starR: number, fills: string[]): Orbit => ({
  count,
  rx: 56,
  ry: 15,
  tilt: -14,
  dur,
  reverse: false,
  starR,
  fills,
});

/** Orbites par palier (tableau § 6.6) : 10 a une seconde orbite croisée, en sens inverse. */
export const ORBITS: Record<LoyaltyTier, Orbit[]> = {
  1: [],
  2: [],
  3: [mainOrbit(1, 6, 6, [RED])],
  4: [mainOrbit(2, 5.5, 6, TRICOLOR)],
  5: [mainOrbit(3, 5, 6, TRICOLOR)],
  7: [mainOrbit(4, 4, 6.5, TRICOLOR)],
  10: [
    mainOrbit(4, 3.5, 6.5, TRICOLOR),
    { count: 3, rx: 52, ry: 12, tilt: 18, dur: 4.5, reverse: true, starR: 5, fills: [WHITE, YELLOW] },
  ],
};

/** Étoile à 5 branches centrée en (cx, cy), en chemin SVG. */
export function starPath(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return `M${pts.join(" L")} Z`;
}

/** Polygone alterné (étoile, rayons) centré sur le badge. */
function burstPoints(n: number, ro: number, ri: number, rot = 0): string {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const r = i % 2 === 0 ? ro : ri;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
}

const ellipsePath = (rx: number, ry: number) =>
  `M ${50 - rx} 50 A ${rx} ${ry} 0 1 0 ${50 + rx} 50 A ${rx} ${ry} 0 1 0 ${50 - rx} 50`;

export const BURST12 = burstPoints(12, 49, 37);
export const BURST16 = burstPoints(16, 42, 33, Math.PI / 16);
export const RAYS24 = burstPoints(24, 49, 30);

/** Une moitié (arrière ou avant) des orbites : chaque orbite découpée par le demi-plan voulu. */
function OrbitHalf({
  orbits,
  clip,
  opacity,
  animated,
}: {
  orbits: Orbit[];
  clip: string;
  opacity: number;
  animated: boolean;
}) {
  return orbits.map((o, oi) => (
    <g key={oi} transform={`rotate(${o.tilt} 50 50)`} clipPath={`url(#${clip})`}>
      {Array.from({ length: o.count }, (_, i) => {
        const frac = i / o.count;
        const angle = Math.PI + frac * 2 * Math.PI * (o.reverse ? -1 : 1);
        const x = 50 + o.rx * Math.cos(angle);
        const y = 50 - o.ry * Math.sin(angle);
        return (
          <path
            key={i}
            data-orbit-star=""
            d={starPath(0, 0, o.starR)}
            fill={o.fills[i % o.fills.length]}
            fillOpacity={opacity}
            stroke={BLACK}
            strokeWidth={0.8}
            transform={animated ? undefined : `translate(${x.toFixed(2)} ${y.toFixed(2)})`}
          >
            {animated && (
              <animateMotion
                path={ellipsePath(o.rx, o.ry)}
                dur={`${o.dur}s`}
                begin={`${(-frac * o.dur).toFixed(2)}s`}
                repeatCount="indefinite"
                keyPoints={o.reverse ? "1;0" : "0;1"}
                keyTimes="0;1"
                calcMode="linear"
              />
            )}
          </path>
        );
      })}
    </g>
  ));
}

function BadgeSvg({
  tier,
  size,
  uid,
  animated,
  className,
}: {
  tier: LoyaltyTier;
  size: number;
  uid: string;
  animated: boolean;
  className: string;
}) {
  const ids = { clip: `${uid}-c`, back: `${uid}-k`, front: `${uid}-f`, gold: `${uid}-g`, hot: `${uid}-h` };
  const orbits = ORBITS[tier];
  const isHex = tier >= 3 && tier <= 5;
  // Classes d'animation CSS (globals.css) : seulement sur le SVG animé.
  const anim = (cls: string) => (animated ? cls : undefined);
  const tagBg = tier <= 2 ? BLACK : tier === 5 || tier === 10 ? RED : YELLOW;
  const tagFg = tier <= 2 ? YELLOW : tier === 5 || tier === 10 ? WHITE : BLACK;
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 100 100"
      overflow="visible"
      className={`${className}${animated && tier === 10 ? " badge-glow" : ""}`}
    >
      <defs>
        {animated && (
          <clipPath id={ids.clip}>
            <circle cx="50" cy="50" r="44" />
          </clipPath>
        )}
        {orbits.length > 0 && (
          <>
            <clipPath id={ids.back} clipPathUnits="userSpaceOnUse">
              <rect x="-30" y="-30" width="160" height="80" />
            </clipPath>
            <clipPath id={ids.front} clipPathUnits="userSpaceOnUse">
              <rect x="-30" y="50" width="160" height="80" />
            </clipPath>
          </>
        )}
        {(tier === 5 || tier === 10) && (
          <linearGradient id={ids.gold} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFF1A6" />
            <stop offset=".45" stopColor={YELLOW} />
            <stop offset="1" stopColor="#B88600" />
          </linearGradient>
        )}
        {tier === 10 && (
          <linearGradient id={ids.hot} x1="0" y1="0" x2="1" y2="1">
            <stop className={anim("badge-stop1")} offset="0" stopColor={YELLOW} />
            <stop className={anim("badge-stop2")} offset="1" stopColor={RED} />
          </linearGradient>
        )}
      </defs>

      <OrbitHalf orbits={orbits} clip={ids.back} opacity={0.55} animated={animated} />

      {tier === 1 && (
        <>
          <circle cx="50" cy="50" r="46" fill={YELLOW} stroke={BLACK} strokeWidth="6" />
          <circle cx="50" cy="50" r="37" fill="none" stroke={BLACK} strokeWidth="1.5" strokeDasharray="3 3" />
        </>
      )}
      {tier === 2 && (
        <>
          <circle cx="50" cy="50" r="48" fill={RED} />
          <circle cx="50" cy="50" r="41" fill={YELLOW} stroke={BLACK} strokeWidth="4" />
          <circle cx="50" cy="50" r="34" fill="none" stroke={BLACK} strokeWidth="1.5" strokeDasharray="3 3" />
        </>
      )}
      {isHex && (
        <>
          <polygon
            points="50,2 92,26 92,74 50,98 8,74 8,26"
            fill={tier === 5 ? `url(#${ids.gold})` : tier === 4 ? RED : YELLOW}
          />
          <polygon
            points="50,9 86,30 86,70 50,91 14,70 14,30"
            fill={BLACK}
            stroke={tier === 5 ? RED : YELLOW}
            strokeWidth="3"
          />
        </>
      )}
      {tier === 7 && (
        <>
          <g className={anim("badge-spin")}>
            <polygon points={BURST12} fill={YELLOW} />
          </g>
          <circle cx="50" cy="50" r="33" fill={BLACK} stroke={RED} strokeWidth="3.5" />
        </>
      )}
      {tier === 10 && (
        <>
          <circle cx="50" cy="50" r="44" fill={RED} className={anim("badge-pulse")} />
          <g className={anim("badge-spin")}>
            <polygon points={RAYS24} fill={YELLOW} />
          </g>
          <g className={anim("badge-spin-r")}>
            <polygon points={BURST16} fill={`url(#${ids.hot})`} />
          </g>
          <circle cx="50" cy="50" r="30" fill={BLACK} stroke={`url(#${ids.gold})`} strokeWidth="4" />
        </>
      )}

      <text
        x="50"
        y={isHex ? 64 : 62}
        textAnchor="middle"
        fontFamily="Bebas Neue, Impact, sans-serif"
        fontSize={tier === 10 ? 36 : 46}
        fill={tier <= 2 ? BLACK : YELLOW}
        className={tier === 10 ? anim("badge-hot") : undefined}
      >
        {tier}
      </text>

      {animated && (
        <g clipPath={`url(#${ids.clip})`}>
          {/* Reflet qui traverse (comme la maquette : la translation CSS remplace l'inclinaison). */}
          <rect className="badge-shine" x="10" y="-20" width="14" height="140" fill={WHITE} opacity=".35" />
        </g>
      )}

      <g transform="rotate(-7 50 82)">
        <rect x="15" y="73" width="70" height="15" fill={tagBg} stroke={BLACK} strokeWidth="1.2" />
        <text
          x="50"
          y="85"
          textAnchor="middle"
          fontFamily="Bebas Neue, Impact, sans-serif"
          fontSize="12.5"
          letterSpacing="1"
          fill={tagFg}
        >
          UFOSTREET
        </text>
      </g>

      <OrbitHalf orbits={orbits} clip={ids.front} opacity={1} animated={animated} />
    </svg>
  );
}

/** `still` : seul le SVG fixe est rendu (petites tailles dans les listes). */
export function LoyaltyBadge({ tier, size = 28, still = false }: { tier: LoyaltyTier; size?: number; still?: boolean }) {
  const label = loyaltyLabel(tier);
  // Identifiants uniques par badge (plusieurs badges du même palier sur une page) ; caractères de
  // useId hors [A-Za-z0-9_-] retirés pour rester sûr dans url(#…).
  const uid = `lb${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-block shrink-0 align-middle"
      style={{ width: size, height: size }}
    >
      {!still && (
        <BadgeSvg
          tier={tier}
          size={size}
          uid={`${uid}a`}
          animated
          className="motion-reduce:hidden print:hidden block badge-anim"
        />
      )}
      <BadgeSvg
        tier={tier}
        size={size}
        uid={`${uid}s`}
        animated={false}
        className={still ? "block" : "hidden motion-reduce:block print:block"}
      />
    </span>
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

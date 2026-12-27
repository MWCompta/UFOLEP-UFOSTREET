import { TEAM_CHALLENGES } from "@/domain/gamification/catalogue";
import type { ChallengeState, TeamChallengeCode } from "@/domain/gamification/types";

const BLACK = "#111111";
const YELLOW = "#FFD400";
const RED = "#E4002B";
const WHITE = "#FFFFFF";
const GREY_FILL = "#D4D4D4";
const GREY_LINE = "#737373";

/** Emblème de chaque défi (texte en Bebas, sans police d'icônes). */
export const EMBLEMS: Record<TeamChallengeCode, string> = {
  serie: "3V",
  invaincus: "0D",
  equilibristes: "=",
  meilleure_attaque: "★",
  remontada: "↑",
  muraille: "▦",
  rebond: "↺",
  finisseurs: "FIN",
  briseurs: "#",
  tir_groupe: "◎",
  demarrage: "»",
};

const STATE_LABELS: Record<ChallengeState, string> = { pending: "à réussir", won: "acquis", failed: "raté" };

export const SHIELD = "M50 3 L93 16 V50 C93 74 76 89 50 97 C24 89 7 74 7 50 V16 Z";

/**
 * Écusson d'un défi d'équipe (spec module 8 § 7) : forme distincte du rond des badges ; silhouette
 * grise tant qu'il reste à réussir, couleurs de la charte une fois acquis, estompé s'il est raté.
 * `name` : libellé précis (atelier d'une Meilleure attaque), à défaut le nom du défi.
 */
export function ChallengeShield({
  code,
  state,
  size,
  name,
}: {
  code: TeamChallengeCode;
  state: ChallengeState;
  size: number;
  name?: string;
}) {
  const label = `${name ?? TEAM_CHALLENGES.find((c) => c.code === code)!.name}, ${STATE_LABELS[state]}`;
  const won = state === "won";
  const emblem = EMBLEMS[code];
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-state={state}
      className="inline-block shrink-0 align-middle"
      style={{ width: size, height: size }}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        width={size}
        height={size}
        viewBox="0 0 100 100"
        opacity={state === "failed" ? "0.4" : undefined}
        className="block"
      >
        <path d={SHIELD} fill={won ? BLACK : GREY_FILL} stroke={won ? YELLOW : GREY_LINE} strokeWidth="6" />
        {won && <path d="M11 22 H89 V32 H11 Z" fill={RED} />}
        <text
          x="50"
          y="70"
          textAnchor="middle"
          fontFamily="Bebas Neue, Impact, sans-serif"
          fontSize={emblem.length > 2 ? 34 : 46}
          fill={won ? (code === "meilleure_attaque" ? YELLOW : WHITE) : GREY_LINE}
        >
          {emblem}
        </text>
      </svg>
    </span>
  );
}

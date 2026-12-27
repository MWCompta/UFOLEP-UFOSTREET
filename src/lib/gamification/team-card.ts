/**
 * Carte d'équipe « jeu vidéo » (spec module 8 § 9) : textes, récompenses et dessin sur un canvas
 * carré, dans le navigateur. Aucun nom de joueur·se ; « Autre département » n'y figure jamais (seuls
 * les paliers de fidélité, lus sans nom).
 */
import { EMBLEMS, SHIELD } from "@/components/gamification/ChallengeShield";
import { challengeName, type Workshop } from "@/components/gamification/ChallengeCard";
import { rarityLabel } from "@/components/gamification/TrophyStrip";
import { BURST12, BURST16, ORBITS, RAYS24, starPath } from "@/components/loyalty/LoyaltyBadge";
import { TEAM_CHALLENGES } from "@/domain/gamification/catalogue";
import type { ChallengeState, GamificationState, TeamChallengeCode } from "@/domain/gamification/types";
import type { LoyaltyTier } from "@/lib/loyalty/badges";
import { radarPoints, wrapLabel } from "@/lib/stats/chart-geometry";
import type { RadarAxis } from "@/lib/stats/sport";
import type { PublicGamification } from "./schemas";

export type TeamCardData = {
  name: string;
  number: number | null;
  category: string;
  rank: number | null;
  radar: RadarAxis[];
  trophies: { code: TeamChallengeCode; label: string; rarity?: string }[];
  challenges: { code: TeamChallengeCode; label: string; state: ChallengeState }[];
  badges: LoyaltyTier[];
  tournament: string;
  logos: { ufolep: string; ufolep54: string; structure: string | null };
};

export type TeamCardImages = {
  ufolep: HTMLImageElement;
  ufolep54: HTMLImageElement;
  structure: HTMLImageElement | null;
};

export function teamCardLines(data: TeamCardData): {
  title: string;
  subtitle: string;
  rankLabel: string;
  footer: string;
} {
  const name = data.name.toLocaleUpperCase("fr");
  return {
    title: data.number === null ? name : `N° ${data.number} ${name}`,
    subtitle: `${data.category} · ${data.tournament}`,
    rankLabel: data.rank === null ? "" : `${data.rank}${data.rank === 1 ? "re" : "e"} du groupe`,
    footer: "Fais vivre le ballon",
  };
}

const order = (code: TeamChallengeCode) => TEAM_CHALLENGES.findIndex((c) => c.code === code);

/**
 * Trophées et défis en cours de la carte. Tournoi clos : les trophées enregistrés avec leur rareté,
 * sans défis. Pendant le tournoi : les défis acquis en trophées, ceux à réussir en silhouette (une
 * seule « Meilleure attaque », tous ateliers confondus) ; les ratés sont omis.
 */
export function cardAwards(
  teamId: string,
  state: GamificationState | null,
  data: PublicGamification | null,
  workshops: Workshop[],
): Pick<TeamCardData, "trophies" | "challenges"> {
  const closed = data?.trophies;
  if (closed) {
    const { rarity } = closed;
    return {
      trophies: closed.teams
        .filter((t) => t.teamId === teamId)
        .sort((a, b) => order(a.code) - order(b.code))
        .map((t) => ({
          code: t.code,
          label: challengeName(t, workshops),
          rarity: rarityLabel(rarity.counts[t.code] ?? 0, rarity.teams, rarity.scope),
        })),
      challenges: [],
    };
  }
  const mine = state?.teams[teamId] ?? [];
  const pending = [...new Set(mine.filter((c) => c.state === "pending").map((c) => c.code))];
  return {
    trophies: mine.filter((c) => c.state === "won").map((c) => ({ code: c.code, label: challengeName(c, workshops) })),
    challenges: pending.map((code) => ({ code, label: challengeName({ code }, workshops), state: "pending" })),
  };
}

export const CARD_SIZE = 1080;

const BLACK = "#111111";
const WHITE = "#FFFFFF";
const YELLOW = "#FFD400";
const RED = "#E4002B";
const GREY = "#A3A3A3";
const GREY_FILL = "#D4D4D4";
const GREY_LINE = "#737373";
export const CARD_FONT = "'Bebas Neue'";

const font = (ctx: CanvasRenderingContext2D, size: number) => {
  ctx.font = `${size}px ${CARD_FONT}, Impact, sans-serif`;
};

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  opts: { align?: CanvasTextAlign; max?: number } = {},
) {
  font(ctx, size);
  ctx.fillStyle = color;
  ctx.textAlign = opts.align ?? "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(value, x, y, opts.max);
}

/** Réduit la taille jusqu'à tenir dans `max` (nom d'équipe long), puis `fillText` comprime au besoin. */
function fitted(ctx: CanvasRenderingContext2D, value: string, size: number, min: number, max: number): number {
  for (; size > min; size -= 2) {
    font(ctx, size);
    if (ctx.measureText(value).width <= max) break;
  }
  return size;
}

/** Image dans un cadre, proportions gardées ; `anchor` : bord aligné sur `x`. */
function logo(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  anchor: "left" | "center" | "right",
  maxW: number,
  maxH: number,
) {
  const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  const left = anchor === "left" ? x : anchor === "right" ? x - w : x - w / 2;
  ctx.drawImage(img, left, 75 - h / 2, w, h);
}

/** Écusson de défi, même dessin que `ChallengeShield`. */
function shield(
  ctx: CanvasRenderingContext2D,
  code: TeamChallengeCode,
  state: ChallengeState,
  x: number,
  y: number,
  size: number,
) {
  const won = state === "won";
  const path = new Path2D(SHIELD);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = won ? BLACK : GREY_FILL;
  ctx.fill(path);
  if (won) {
    ctx.fillStyle = RED;
    ctx.fillRect(11, 22, 78, 10);
  }
  ctx.strokeStyle = won ? YELLOW : GREY_LINE;
  ctx.lineWidth = 6;
  ctx.stroke(path);
  const emblem = EMBLEMS[code];
  const color = won ? (code === "meilleure_attaque" ? YELLOW : WHITE) : GREY_LINE;
  text(ctx, emblem, 50, 70, emblem.length > 2 ? 34 : 46, color, { align: "center" });
  ctx.restore();
}

function disc(ctx: CanvasRenderingContext2D, r: number, fill: string | CanvasGradient, stroke?: string, width = 0) {
  ctx.beginPath();
  ctx.arc(50, 50, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function poly(ctx: CanvasRenderingContext2D, points: string, fill: string, stroke?: string, width = 0) {
  const path = new Path2D(`M${points}Z`);
  ctx.fillStyle = fill;
  ctx.fill(path);
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke(path);
  }
}

/** Badge de fidélité figé, même dessin que le SVG fixe de `LoyaltyBadge` (étoiles sur leur orbite). */
function badge(ctx: CanvasRenderingContext2D, tier: LoyaltyTier, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);

  const stars = (front: boolean) => {
    for (const o of ORBITS[tier]) {
      ctx.save();
      ctx.translate(50, 50);
      ctx.rotate((o.tilt * Math.PI) / 180);
      ctx.translate(-50, -50);
      ctx.beginPath();
      ctx.rect(-30, front ? 50 : -30, 160, 80);
      ctx.clip();
      for (let i = 0; i < o.count; i++) {
        const angle = Math.PI + (i / o.count) * 2 * Math.PI * (o.reverse ? -1 : 1);
        const star = new Path2D(starPath(50 + o.rx * Math.cos(angle), 50 - o.ry * Math.sin(angle), o.starR));
        ctx.globalAlpha = front ? 1 : 0.55;
        ctx.fillStyle = o.fills[i % o.fills.length];
        ctx.fill(star);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = BLACK;
        ctx.lineWidth = 0.8;
        ctx.stroke(star);
      }
      ctx.restore();
    }
  };

  stars(false);
  // Liseré blanc : les badges à fond noir restent lisibles sur la carte noire.
  if (tier >= 3 && tier <= 5) {
    poly(ctx, "50,2 92,26 92,74 50,98 8,74 8,26", tier === 4 ? RED : YELLOW, WHITE, 2);
    poly(ctx, "50,9 86,30 86,70 50,91 14,70 14,30", BLACK, tier === 5 ? RED : YELLOW, 3);
  } else if (tier === 1) {
    disc(ctx, 46, YELLOW, WHITE, 3);
  } else if (tier === 2) {
    disc(ctx, 48, RED);
    disc(ctx, 41, YELLOW, BLACK, 4);
  } else if (tier === 7) {
    poly(ctx, BURST12, YELLOW);
    disc(ctx, 33, BLACK, RED, 3.5);
  } else {
    disc(ctx, 44, RED);
    poly(ctx, RAYS24, YELLOW);
    const hot = ctx.createLinearGradient(0, 0, 100, 100);
    hot.addColorStop(0, YELLOW);
    hot.addColorStop(1, RED);
    ctx.fillStyle = hot;
    ctx.fill(new Path2D(`M${BURST16}Z`));
    disc(ctx, 30, BLACK, YELLOW, 4);
  }
  const hex = tier >= 3 && tier <= 5;
  text(ctx, String(tier), 50, hex ? 64 : 62, tier === 10 ? 36 : 46, tier <= 2 ? BLACK : YELLOW, { align: "center" });

  ctx.save();
  ctx.translate(50, 82);
  ctx.rotate((-7 * Math.PI) / 180);
  ctx.translate(-50, -82);
  ctx.fillStyle = tier <= 2 ? BLACK : tier === 5 || tier === 10 ? RED : YELLOW;
  ctx.fillRect(15, 73, 70, 15);
  const tag = tier <= 2 ? YELLOW : tier === 5 || tier === 10 ? WHITE : BLACK;
  text(ctx, "UFOSTREET", 50, 85, 12.5, tag, { align: "center" });
  ctx.restore();

  stars(true);
  ctx.restore();
}

/** Radar par famille d'ateliers (même géométrie que la page des statistiques). */
function radar(ctx: CanvasRenderingContext2D, axes: RadarAxis[], cx: number, cy: number, radius: number) {
  if (axes.length === 0 || axes.every((a) => a.value === null)) {
    text(ctx, "Pas encore de statistiques", cx, cy, 30, GREY, { align: "center" });
    return;
  }
  const spokes = radarPoints(
    axes.map(() => 1),
    radius,
  );
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = "rgba(255,255,255,0.3)";
  ctx.lineWidth = 2;
  for (const share of [0.25, 0.5, 0.75, 1]) {
    ctx.beginPath();
    ctx.arc(0, 0, radius * share, 0, 2 * Math.PI);
    ctx.stroke();
  }
  for (const p of spokes) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  const points = radarPoints(
    axes.map((a) => a.value),
    radius,
  );
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = "rgba(255,212,0,0.55)";
  ctx.fill();
  ctx.strokeStyle = YELLOW;
  ctx.lineWidth = 4;
  ctx.stroke();
  spokes.forEach((p, i) => {
    const { label, value } = axes[i];
    const lines = [...wrapLabel(label, 14), value === null ? "—" : `${Math.round(value * 100)} %`];
    const x = p.x * 1.13;
    const align = Math.abs(p.x) < 1 ? "center" : p.x > 0 ? "left" : "right";
    // Au-dessus du point en haut, au-dessous en bas, centré sur les côtés.
    const top = p.y * 1.13 + ((p.y / radius - 1) * (lines.length - 1) * 24) / 2 + (p.y / radius) * 6 + 8;
    lines.forEach((line, j) =>
      text(ctx, line, x, top + j * 24, 24, j === lines.length - 1 ? YELLOW : WHITE, { align }),
    );
  });
  ctx.restore();
}

/**
 * Lignes d'un nom de trophée, jamais coupé par « … » (l'atelier d'une Meilleure attaque doit se lire) :
 * 3 lignes au plus en 22 px, puis police réduite pour les très longs.
 */
export function trophyLabel(label: string): { lines: string[]; size: number } {
  let chars = 18;
  let lines = wrapLabel(label, chars, 3);
  while (chars < label.length && lines.some((line) => line.endsWith("…"))) lines = wrapLabel(label, ++chars, 3);
  return { lines, size: Math.floor((22 * 18) / chars) };
}

/**
 * Cases de trophées de la carte, en 3 colonnes : 4 rangées (12) ; 3 rangées (9) avec la rareté, plus
 * haute de deux lignes, ou quand les défis en cours occupent le bas.
 */
export function trophyGrid(data: Pick<TeamCardData, "trophies" | "challenges">): { max: number; pitch: number } {
  if (data.trophies.some((t) => t.rarity)) return { max: 9, pitch: 170 };
  return { max: data.challenges.length > 0 ? 9 : 12, pitch: 132 };
}

/** Au plus `max` éléments ; s'il en reste, le dernier emplacement est laissé à « +n ». */
export function fit<T>(items: T[], max: number): { shown: T[]; more: number } {
  const shown = items.length > max ? items.slice(0, max - 1) : items;
  return { shown, more: items.length - shown.length };
}

/** Dessine la carte sur un canvas de `CARD_SIZE` de côté ; la police doit être déjà chargée. */
export function drawTeamCard(ctx: CanvasRenderingContext2D, data: TeamCardData, images: TeamCardImages): void {
  const lines = teamCardLines(data);
  ctx.fillStyle = BLACK;
  ctx.fillRect(0, 0, CARD_SIZE, CARD_SIZE);

  // Bandeau blanc des logos, dans l'ordre du site : UFOLEP, structure, UFOLEP 54.
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, CARD_SIZE, 150);
  logo(ctx, images.ufolep, 40, "left", 300, 72);
  if (images.structure) logo(ctx, images.structure, CARD_SIZE / 2, "center", 320, 120);
  logo(ctx, images.ufolep54, CARD_SIZE - 40, "right", 300, 100);
  ctx.fillStyle = YELLOW;
  ctx.fillRect(0, 150, CARD_SIZE, 10);

  const size = fitted(ctx, lines.title, 92, 48, 1000);
  text(ctx, lines.title, 540, 252, size, WHITE, { align: "center", max: 1000 });
  text(ctx, lines.subtitle, 540, 300, 34, GREY, { align: "center", max: 1000 });
  if (lines.rankLabel) {
    font(ctx, 40);
    const width = ctx.measureText(lines.rankLabel).width + 48;
    ctx.fillStyle = RED;
    ctx.fillRect(540 - width / 2, 318, width, 52);
    text(ctx, lines.rankLabel, 540, 358, 40, WHITE, { align: "center" });
  }

  radar(ctx, data.radar, 285, 575, 120);

  // Trophées : 3 colonnes (voir `trophyGrid`) ; rareté sur deux lignes, sans compression.
  text(ctx, "Trophées", 570, 420, 44, YELLOW);
  if (data.trophies.length === 0) text(ctx, "Aucun pour le moment", 570, 468, 28, GREY);
  const grid = trophyGrid(data);
  const trophies = fit(data.trophies, grid.max);
  const cell = (i: number) => ({ x: 570 + (i % 3) * 160, y: 436 + Math.floor(i / 3) * grid.pitch });
  trophies.shown.forEach((t, i) => {
    const { x, y } = cell(i);
    shield(ctx, t.code, "won", x + 50, y, 54);
    const label = trophyLabel(t.label);
    const rarity = t.rarity ? wrapLabel(t.rarity, 17) : [];
    [...label.lines, ...rarity].forEach((line, j) => {
      const named = j < label.lines.length;
      text(ctx, line, x + 77, y + 74 + j * 22, named ? label.size : 22, named ? WHITE : GREY, {
        align: "center",
        max: 152,
      });
    });
  });
  if (trophies.more > 0) {
    const { x, y } = cell(trophies.shown.length);
    text(ctx, `+${trophies.more}`, x + 77, y + 48, 48, YELLOW, { align: "center" });
  }

  // Badges de fidélité, en bas à gauche ; ils se chevauchent au lieu de passer à la ligne.
  if (data.badges.length > 0) {
    text(ctx, "Badges", 40, 760, 36, YELLOW);
    const step = Math.min(84, (480 - 76) / Math.max(1, data.badges.length - 1));
    data.badges.forEach((tier, i) => badge(ctx, tier, 48 + i * step, 774, 68));
  }

  // Défis en cours (tournoi non clos) : silhouettes sur 4 colonnes, 3 rangées au plus.
  if (data.challenges.length > 0) {
    text(ctx, "Défis en cours", 40, 884, 36, YELLOW);
    const challenges = fit(data.challenges, 12);
    const at = (i: number) => ({ x: 40 + (i % 4) * 255, y: 896 + Math.floor(i / 4) * 46 });
    challenges.shown.forEach((c, i) => {
      const { x, y } = at(i);
      shield(ctx, c.code, c.state, x, y, 40);
      text(ctx, c.label, x + 50, y + 29, 24, WHITE, { max: 195 });
    });
    if (challenges.more > 0) {
      const { x, y } = at(challenges.shown.length);
      text(ctx, `+${challenges.more}`, x + 50, y + 29, 28, YELLOW);
    }
  }

  ctx.fillStyle = RED;
  ctx.fillRect(0, 1040 - 4, CARD_SIZE, 44);
  text(ctx, lines.footer, 540, 1070, 34, WHITE, { align: "center" });
}

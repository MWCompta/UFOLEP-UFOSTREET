import type { PublishedSnapshot } from "@/domain/schedule/snapshot";

/** Délai de grâce après le dernier tour d'un jour ou après un bloc rupture. */
export const EDIT_GRACE_MINUTES = 15;

export type DeadlineMatch = {
  phase: "rotation" | "rupture";
  round: number | null;
  breakIndex: number | null;
  /** Informatif : le jour retenu est celui du tour ou du bloc dans le planning publié. */
  dayIndex: number;
};

/** Ajoute des secondes à un instant ISO en gardant son décalage (« +02:00 ») ; « Z » si aucun. */
export function plusSeconds(iso: string, seconds: number): string {
  const ms = Date.parse(iso) + seconds * 1000;
  const m = /([+-])(\d{2}):(\d{2})$/.exec(iso);
  if (!m) return new Date(ms).toISOString();
  const offset = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
  // Heure murale au décalage d'origine, puis suffixe recopié.
  return new Date(ms + offset * 60_000).toISOString().slice(0, 19) + m[0];
}

const plusMinutes = (iso: string, minutes: number): string => plusSeconds(iso, minutes * 60);

/**
 * Heure limite de saisie / correction libre d'une rencontre (spec § 6.12.6),
 * règle reproduite à l'identique en SQL (tâche 3) :
 *
 * - Rotation, tour R (jour D = `rounds[R].dayIndex` du planning publié) :
 *   s'il existe un tour de rotation R' > R du même jour D, limite = début du
 *   plus petit de ces tours (`rounds[R'].start`), même si un bloc (rupture,
 *   pause) s'intercale ; sinon (dernier tour du jour D) limite =
 *   `rounds[R].end` + 15 min.
 * - Rupture, bloc B : limite = `breaks[B].end` + 15 min.
 * - Instants comparés en absolu ; l'ISO renvoyé garde le décalage de Paris du
 *   planning.
 *
 * Lève une erreur si le tour ou le bloc n'existe pas dans le planning publié.
 */
export function editDeadline(snapshot: PublishedSnapshot, match: DeadlineMatch): string {
  if (match.phase === "rotation") {
    const r = snapshot.rounds.find((x) => x.round === match.round);
    if (!r) throw new Error(`Tour inconnu : ${match.round}`);
    const next = snapshot.rounds
      .filter((x) => x.dayIndex === r.dayIndex && x.round > r.round)
      .sort((a, b) => a.round - b.round)[0];
    return next ? next.start : plusMinutes(r.end, EDIT_GRACE_MINUTES);
  }
  const b = snapshot.breaks.find((x) => x.breakIndex === match.breakIndex);
  const end = b?.end ?? snapshot.timeline.find((e) => e.breakIndex === match.breakIndex)?.end;
  if (!end) throw new Error(`Bloc inconnu : ${match.breakIndex}`);
  return plusMinutes(end, EDIT_GRACE_MINUTES);
}

/**
 * Tour de rotation en cours, ou à venir s'il n'y en a pas en cours (avant le
 * premier tour, pendant une pause, un bloc ou la nuit) : le premier tour, par
 * heure de début, dont la fin est strictement après `now`. Null une fois le
 * dernier tour terminé.
 */
export function currentRound(snapshot: PublishedSnapshot, now: Date): { dayIndex: number; round: number } | null {
  const t = now.getTime();
  const r = [...snapshot.rounds]
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.round - b.round)
    .find((x) => Date.parse(x.end) > t);
  return r ? { dayIndex: r.dayIndex, round: r.round } : null;
}

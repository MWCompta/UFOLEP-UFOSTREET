"use client";

import { useState } from "react";
import {
  ANIMATION_MS,
  newEvents,
  pickAnimation,
  type AnimationGroup,
  type ChallengeEvent,
} from "@/domain/gamification/animations";
import type { GamificationState } from "@/domain/gamification/types";

/** Ce que l'écran garde d'un pas à l'autre. */
export type AnimationMemory = {
  /** Dernier état comparé ; null : pas de référence (chargement, lecture manquante). */
  prev: GamificationState | null;
  /** Événements en attente de la prochaine animation. */
  queue: ChallengeEvent[];
  lastStartedAt: number | null;
  /**
   * Animation en cours : ses groupes, les événements d'où ils viennent et le début de la précédente
   * (rendus à la file et au délai si elle est interrompue).
   */
  showing: {
    groups: AnimationGroup[];
    events: ChallengeEvent[];
    startedAt: number;
    previousStartedAt: number | null;
  } | null;
};

export const INITIAL_ANIMATIONS: AnimationMemory = { prev: null, queue: [], lastStartedAt: null, showing: null };

export type AnimationStep = {
  /** Horloge locale, en ms. */
  now: number;
  /** Écran pris (alerte de station, fin de période, annonce, podium) : rien ne démarre, l'animation en cours s'arrête. */
  blocked: boolean;
  /** Résultats, déroulé et gamification ont chacun été lus avec succès (sinon : pas de référence). */
  ready: boolean;
};

/** L'événement est-il toujours vrai dans l'état présent (une correction a pu le retirer) ? */
function stillWon(state: GamificationState, e: ChallengeEvent): boolean {
  if (e.kind === "collective") return state.collective.some((c) => c.code === e.code && c.state === "won");
  return (state.teams[e.teamId] ?? []).some(
    (c) => c.code === e.code && c.workshopId === e.workshopId && c.state === "won",
  );
}

/**
 * Un pas des animations de l'écran géant (spec module 8 § 10), sans React. Le premier état complet
 * sert de référence et n'annonce rien ; une lecture manquante ou en échec efface la référence, reprise
 * sans annonce au retour de toutes les lectures. Les défis réussis depuis l'état précédent rejoignent
 * la file, d'où sont retirés ceux qu'une correction a défaits ; la file part en une animation de
 * `ANIMATION_MS` au plus tôt 3 min après le début de la précédente, jamais pendant que l'écran est pris.
 * Une animation interrompue avant sa fin (écran pris, horloge revenue en arrière) rend ses événements
 * en tête de file et ne consomme pas le délai : elle repasse dès que possible (toujours filtrée par
 * l'état présent). Horloge revenue en arrière : délais comptés depuis maintenant.
 */
export function stepAnimations(
  mem: AnimationMemory,
  state: GamificationState | null,
  { now, blocked, ready }: AnimationStep,
): AnimationMemory {
  const clamp = (t: number | null) => (t !== null && t > now ? now : t);
  let lastStartedAt = clamp(mem.lastStartedAt);
  let pending = mem.queue;
  let running = mem.showing;
  if (running) {
    const elapsed = now - running.startedAt;
    if (elapsed >= ANIMATION_MS) running = null;
    else if (blocked || elapsed < 0) {
      // Interrompue : ses événements repassent en tête, le délai repart du début précédent.
      pending = [...running.events, ...pending];
      lastStartedAt = clamp(running.previousStartedAt);
      running = null;
    }
  }

  if (!state || !ready) return { prev: null, queue: pending, lastStartedAt, showing: running };

  const arrived = mem.prev && mem.prev !== state ? newEvents(mem.prev, state) : [];
  const queue = [...pending, ...arrived].filter((e) => stillWon(state, e));
  if (running) return { prev: state, queue, lastStartedAt, showing: running };

  const pick = pickAnimation(queue, { now, lastStartedAt, blocked });
  if (!pick.show) return { prev: state, queue, lastStartedAt, showing: null };
  return {
    prev: state,
    queue: pick.queue,
    lastStartedAt: now,
    showing: { groups: pick.show, events: queue, startedAt: now, previousStartedAt: lastStartedAt },
  };
}

/**
 * Animation à afficher sur l'écran géant (groupes de la file, null sinon), recalculée à chaque rendu
 * dont l'état, l'horloge, le blocage ou la disponibilité des lectures change (`stepAnimations`).
 * Le même tableau est renvoyé pendant toute l'animation.
 */
export function useChallengeAnimations(
  state: GamificationState | null,
  opts: AnimationStep,
): AnimationGroup[] | null {
  const { now, blocked, ready } = opts;
  const [memo, setMemo] = useState<{ mem: AnimationMemory; at: AnimationStep & { state: GamificationState | null } }>(
    () => ({ mem: stepAnimations(INITIAL_ANIMATIONS, state, opts), at: { state, now, blocked, ready } }),
  );
  const { at } = memo;
  let mem = memo.mem;
  if (at.state !== state || at.now !== now || at.blocked !== blocked || at.ready !== ready) {
    // Mise à jour pendant le rendu (« informations des rendus précédents ») : pas d'effet ni de ref.
    mem = stepAnimations(mem, state, { now, blocked, ready });
    setMemo({ mem, at: { state, now, blocked, ready } });
  }
  return mem.showing?.groups ?? null;
}

/**
 * Cartes coachs jouées pendant la session sur l'écran de saisie : sans
 * re-rendu serveur après chaque enregistrement (limite de calcul des Workers),
 * les cartes restantes lues au chargement sont ajustées dans le navigateur avec
 * les rencontres enregistrées depuis. Pur, sans React.
 */
import type { CoachCard } from "@/domain/scoring/match-points";

const CARD_ORDER: readonly CoachCard[] = ["cheh", "coach_duel", "double_point"];

/** Carte jouée par chaque équipe d'une rencontre (null : aucune). */
export type MatchCards = Record<string, CoachCard | null>;

/** Par rencontre enregistrée pendant la session : cartes au chargement (`before`) et actuelles (`after`). */
export type CardChanges = Record<string, { before: MatchCards; after: MatchCards }>;

/** Cartes jouées d'une saisie ou d'un résultat (une équipe forfait ne joue pas de carte). */
export function matchCards(teams: { teamId: string; card?: CoachCard | null; forfeit?: boolean }[]): MatchCards {
  return Object.fromEntries(teams.map((t) => [t.teamId, t.forfeit ? null : (t.card ?? null)]));
}

/** Enregistrement d'une rencontre : garde ses cartes au chargement (premier `before`), remplace `after`. */
export function recordCardChange(
  changes: CardChanges,
  matchId: string,
  before: MatchCards,
  after: MatchCards,
): CardChanges {
  return { ...changes, [matchId]: { before: changes[matchId]?.before ?? before, after } };
}

/**
 * Cartes encore disponibles pour `teamId` dans la rencontre `matchId` : cartes restantes
 * au chargement, plus celles libérées, moins celles jouées depuis dans les autres rencontres.
 */
export function availableCards(
  teamId: string,
  matchId: string,
  cardsLeft: readonly CoachCard[],
  changes: CardChanges,
): CoachCard[] {
  const cards = new Set(cardsLeft);
  for (const [id, { before, after }] of Object.entries(changes)) {
    if (id === matchId) continue;
    const was = before[teamId] ?? null;
    const now = after[teamId] ?? null;
    if (was === now) continue;
    if (was) cards.add(was);
    if (now) cards.delete(now);
  }
  return CARD_ORDER.filter((c) => cards.has(c));
}

export const CARD_FORFEIT_LOCKED =
  "Cette équipe a joué une carte coach : elle ne peut pas être déclarée forfait après la fin du tournoi.";

/**
 * Correction après la fin du tournoi : vrai si une équipe qui a joué une carte coach (enregistrée) est
 * déclarée forfait (sa carte serait retirée ; cartes figées, refus de la base CORRECTION_CARDS_LOCKED).
 */
export function forfeitWithStoredCard(entries: { teamId: string; forfeit?: boolean }[], stored: MatchCards): boolean {
  return entries.some((e) => e.forfeit === true && !!stored[e.teamId]);
}

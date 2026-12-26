/**
 * Badges de fidélité (module 6c, spec § 6.5 ; base : `tournament_player_badges`, migration
 * `20261228002300_duplicates_badges.sql`). Pour chaque joueur·se d'un tournoi : nombre d'UFOSTREET
 * déjà faits (participations passées) et passage dans un autre département. Réservé à ceux qui gèrent
 * le tournoi : jamais sur les pages publiques ni dans les exports.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

/**
 * Paliers des badges de nombre (N = participations passées) ; seul le plus haut atteint s'affiche.
 * Module 7 (spec § 6.6) : 15 et 20 supprimés, 10 participations ou plus → badge 10.
 */
export const LOYALTY_TIERS = [1, 2, 3, 4, 5, 7, 10] as const;
export type LoyaltyTier = (typeof LOYALTY_TIERS)[number];

/** Plus haut palier atteint avec `previous` participations passées ; null sous le premier palier. */
export function loyaltyTier(previous: number): LoyaltyTier | null {
  let tier: LoyaltyTier | null = null;
  for (const t of LOYALTY_TIERS) if (previous >= t) tier = t;
  return tier;
}

/** Libellé accessible d'un badge de nombre. */
export function loyaltyLabel(tier: LoyaltyTier): string {
  return tier === 1 ? "1 UFOSTREET déjà fait" : `${tier} UFOSTREET déjà faits`;
}

/** Libellé accessible du badge « Autre département ». */
export const OTHER_COMMITTEE_LABEL = "Déjà venu·e à un UFOSTREET dans un autre département";

export const playerBadgesSchema = z.array(
  z.object({
    playerId: z.string(),
    previous: z.number().int().min(0),
    otherCommittee: z.boolean(),
  }),
);
export type PlayerBadge = z.infer<typeof playerBadgesSchema>[number];

/** Vrai si le·la joueur·se a au moins un badge à afficher. */
export function hasLoyaltyBadge(badge: PlayerBadge | undefined): boolean {
  return badge !== undefined && (loyaltyTier(badge.previous) !== null || badge.otherCommittee);
}

/**
 * Badges des joueur·ses du tournoi, par identifiant (une seule lecture). Lecture en erreur ou
 * illisible : aucun badge (la page s'affiche sans).
 */
export async function readPlayerBadges(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<Map<string, PlayerBadge>> {
  let res: { data: unknown; error: { message: string } | null };
  try {
    res = await supabase.rpc("tournament_player_badges", { p_tournament_id: tournamentId });
  } catch (e) {
    res = { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
  }
  const { data, error } = res;
  if (error) {
    console.error("tournament_player_badges", error.message);
    return new Map();
  }
  const r = playerBadgesSchema.safeParse(data);
  if (!r.success) {
    console.error("tournament_player_badges : forme invalide", r.error.message);
    return new Map();
  }
  return new Map(r.data.map((b) => [b.playerId, b]));
}

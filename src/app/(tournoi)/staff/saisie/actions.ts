"use server";

import { z } from "zod";
import {
  failure,
  rpcFailure,
  saveResult,
  settleForfeitDuels,
  type ActionFailure,
  type SaveInput,
  type SaveResult,
} from "@/lib/results/save";
import { createServerSupabase } from "@/lib/supabase/server";

const uuid = z.string().uuid();

/**
 * Saisie ou correction d'un résultat : barème de l'atelier et réglages lus en
 * base, saisie validée, points calculés ici, puis `save_match_result` (droits,
 * délai, version, cartes : la base fait foi). En conflit de version, renvoie le
 * résultat actuel. Un double envoi identique renvoie la version enregistrée.
 *
 * Pas de revalidatePath : il re-rendrait tout l'écran de saisie (staff_results contrôlé
 * en entier, instantané, rencontres) dans la même requête, au-delà des 10 ms de calcul
 * des Workers. L'écran garde la version dans chaque rencontre et partage les cartes
 * coachs jouées (`CardUsageProvider`) ; la table relit staff_results elle-même.
 */
export async function saveMatchResult(input: SaveInput): Promise<SaveResult> {
  const supabase = await createServerSupabase();
  return saveResult(supabase, input);
}

/**
 * Forfait de journée (table de marque) : `declare_day_forfeit`, puis résultat
 * complet de chaque duel à venir (adversaire vainqueur forfeitScore–0).
 */
export async function declareDayForfeit(
  tournamentId: string,
  teamId: string,
): Promise<{ ok: true; matchIds: string[]; saved: number; failed: number; closed: number } | ActionFailure> {
  if (!uuid.safeParse(tournamentId).success || !uuid.safeParse(teamId).success) return failure("FORBIDDEN");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("declare_day_forfeit", { p_team_id: teamId });
  if (error) return rpcFailure(error);
  const matchIds = z.array(z.string()).safeParse(data ?? []);
  const ids = matchIds.success ? matchIds.data : [];
  const { saved, failed, closed } = await settleForfeitDuels(supabase, tournamentId, teamId, ids);
  // Pas de revalidatePath : la table relit staff_results dans le navigateur après l'action,
  // et les pages staff (dynamiques) relisent la base à chaque affichage.
  return { ok: true, matchIds: ids, saved, failed, closed };
}

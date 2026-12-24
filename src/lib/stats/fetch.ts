/**
 * Lecture et calcul des statistiques sportives d'un tournoi par son adresse publique, avec le client
 * Supabase du navigateur (ou du serveur, sans calcul lourd) : mêmes lectures publiques que la clôture
 * (`readClosureInput`) plus les familles d'ateliers (`public_workshop_families`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { parsed, readClosureInput } from "@/lib/closure/fetch";
import { buildClosure, type Closure, type ClosureSnapshot } from "@/lib/closure/results";
import { workshopFamiliesSchema } from "./schemas";
import { buildSportStats, type SportStats } from "./sport";

/** `no_schedule` : aucun planning publié ; `read_error` : lecture en erreur ou illisible. */
export type SportStatsFetch = { ok: true; stats: SportStats } | { ok: false; reason: "no_schedule" | "read_error" };

/** Comme `SportStatsFetch`, avec la clôture (podiums) et le planning publié (durées des journées). */
export type SportStatsRead =
  | { ok: true; stats: SportStats; closure: Closure; snapshot: ClosureSnapshot }
  | { ok: false; reason: "no_schedule" | "read_error" };

/**
 * Statistiques sportives, avec la clôture et le planning publié dont elles sont calculées (onglet du
 * chargé : une seule lecture du planning), ou la raison de leur absence. `closed` : tournoi terminé
 * ou archivé, calcul à `CLOSED_NOW` (sinon à l'heure du navigateur).
 */
export async function readSportStats(
  supabase: SupabaseClient,
  slug: string,
  opts: { closed: boolean },
): Promise<SportStatsRead> {
  const [read, familiesRes] = await Promise.all([
    readClosureInput(supabase, slug, undefined, { closed: opts.closed }),
    supabase.rpc("public_workshop_families", { p_slug: slug }),
  ]);
  if (!read.ok) return read;
  const families = parsed("public_workshop_families", familiesRes, workshopFamiliesSchema);
  if (!families) return { ok: false, reason: "read_error" };

  // Une seule heure de calcul pour la clôture et les statistiques.
  const input = { ...read.input, now: read.input.now ?? new Date() };
  const closure = buildClosure(input);
  return {
    ok: true,
    closure,
    snapshot: input.snapshot,
    stats: buildSportStats({
      closure,
      snapshot: input.snapshot,
      results: input.results,
      finals: input.finals,
      families: families.data,
      now: input.now,
      live: input.live,
    }),
  };
}

/**
 * Statistiques sportives, ou la raison de leur absence ; jamais de résultat partiel. `closed` :
 * tournoi terminé ou archivé, calcul à `CLOSED_NOW` (sinon à l'heure du navigateur).
 */
export async function fetchSportStats(
  supabase: SupabaseClient,
  slug: string,
  opts: { closed: boolean },
): Promise<SportStatsFetch> {
  const read = await readSportStats(supabase, slug, opts);
  return read.ok ? { ok: true, stats: read.stats } : read;
}

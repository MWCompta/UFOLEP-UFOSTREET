/**
 * Lecture et calcul des résultats de clôture d'un tournoi par son adresse publique, avec le client
 * Supabase du serveur ou du navigateur (aucune dépendance serveur) : lectures publiques du classement
 * (`public_schedule`, `public_results`, `public_finals`, `public_live`) et format de la phase finale.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_FINALS, finalsConfigSchema, type FinalsFormat } from "@/domain/tournament/finals";
import { publicFinalsSchema } from "@/lib/finals/schemas";
import { publicLiveSchema } from "@/lib/live/schemas";
import { publicResultsSchema } from "@/lib/results/schemas";
import { publishedScheduleSchema } from "@/lib/schedule/published";
import { buildClosure, finishWarnings, type Closure, type ClosureInput } from "./results";

/** `no_schedule` : aucun planning publié ; `read_error` : lecture en erreur ou illisible. */
export type ClosureFetch = { ok: true; closure: Closure } | { ok: false; reason: "no_schedule" | "read_error" };

export type Reply = { data: unknown; error: { message: string } | null };
export type Schema<T> = {
  safeParse(data: unknown): { success: true; data: T } | { success: false; error: { message: string } };
};

/** Lecture contrôlée ; null (journalisé) si elle est en erreur ou de forme invalide. */
export function parsed<T>(name: string, res: Reply, schema: Schema<T>): { data: T } | null {
  if (res.error) {
    console.error(name, res.error.message);
    return null;
  }
  const r = schema.safeParse(res.data);
  if (r.success) return { data: r.data };
  console.error(`${name} : forme invalide`, r.error.message);
  return null;
}

/** Comme `parsed`, où null (non publié) est une réponse valide. */
export function parsedOrNull<T>(name: string, res: Reply, schema: Schema<T>): { data: T | null } | null {
  return !res.error && res.data == null ? { data: null } : parsed(name, res, schema);
}

async function readFinalsFormat(supabase: SupabaseClient, slug: string): Promise<FinalsFormat | null> {
  const { data, error } = await supabase.from("tournaments").select("finals").eq("slug", slug).maybeSingle();
  if (error || !data) {
    console.error("tournaments", error?.message ?? "introuvable");
    return null;
  }
  const finals = finalsConfigSchema.safeParse(data.finals);
  return finals.success ? finals.data.format : DEFAULT_FINALS.format;
}

/**
 * Heure de calcul d'un tournoi terminé ou archivé : après tout créneau. Le classement ne suit plus
 * l'horloge (points de repos des tours restants acquis) : mêmes résultats partout, à tout moment.
 */
export const CLOSED_NOW = new Date("9999-12-31T23:59:59Z");

/** Lectures de la clôture prêtes au calcul, ou la raison de leur absence (voir `fetchClosure`). */
export type ClosureRead = { ok: true; input: ClosureInput } | { ok: false; reason: "no_schedule" | "read_error" };

/**
 * Lectures publiques de la clôture (planning, résultats, phase finale, déroulé, format de la phase
 * finale), contrôlées et assemblées en entrée de `buildClosure` ; partagées par les statistiques.
 */
export async function readClosureInput(
  supabase: SupabaseClient,
  slug: string,
  finalsFormat?: FinalsFormat,
  { closed = false }: { closed?: boolean } = {},
): Promise<ClosureRead> {
  const [scheduleRes, resultsRes, finalsRes, liveRes, format] = await Promise.all([
    supabase.rpc("public_schedule", { p_slug: slug }),
    supabase.rpc("public_results", { p_slug: slug }),
    supabase.rpc("public_finals", { p_slug: slug }),
    supabase.rpc("public_live", { p_slug: slug }),
    finalsFormat ?? readFinalsFormat(supabase, slug),
  ]);

  const schedule = parsedOrNull("public_schedule", scheduleRes, publishedScheduleSchema);
  if (!schedule) return { ok: false, reason: "read_error" };
  if (!schedule.data) return { ok: false, reason: "no_schedule" };

  const results = parsed("public_results", resultsRes, publicResultsSchema);
  const finals = parsedOrNull("public_finals", finalsRes, publicFinalsSchema);
  const live = parsedOrNull("public_live", liveRes, publicLiveSchema);
  if (!results || !finals || !live || !format) return { ok: false, reason: "read_error" };

  return {
    ok: true,
    input: {
      snapshot: schedule.data.snapshot,
      results: results.data,
      finals: finals.data,
      tieBreakers: results.data.tieBreakers,
      finalsFormat: format,
      live: live.data && { delays: live.data.delays, closedWorkshopIds: live.data.closedWorkshopIds },
      ...(closed ? { now: CLOSED_NOW } : {}),
    },
  };
}

/**
 * Résultats de clôture, ou la raison de leur absence. Phase finale ou déroulé illisible : jamais de
 * résultat partiel (places ou ateliers fermés faux) ; null de ces lectures (non publié) : calcul sans
 * eux. `finalsFormat` évite de relire le tournoi quand l'appelant l'a déjà. `closed` : tournoi terminé
 * ou archivé, calcul à `CLOSED_NOW` (sinon à l'heure du navigateur, avertissement de fin de tournoi).
 */
export async function fetchClosure(
  supabase: SupabaseClient,
  slug: string,
  finalsFormat?: FinalsFormat,
  opts: { closed?: boolean } = {},
): Promise<ClosureFetch> {
  const read = await readClosureInput(supabase, slug, finalsFormat, opts);
  return read.ok ? { ok: true, closure: buildClosure(read.input) } : read;
}

/** Avertissements de fin de tournoi (spec module 6a § 5.0) : rien n'est bloqué. */
export function closureWarnings(fetched: ClosureFetch): string[] {
  if (fetched.ok) return finishWarnings(fetched.closure.units);
  return [
    fetched.reason === "no_schedule"
      ? "Aucun planning publié : aucun résultat ne sera affiché."
      : "Impossible de vérifier les résultats pour le moment : vous pouvez terminer quand même ou réessayer.",
  ];
}

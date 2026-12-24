"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { DEFAULT_FINALS } from "@/domain/tournament/finals";
import { defaultSettings } from "@/domain/tournament/settings";
import { tournamentSlug } from "@/domain/tournament/slug";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { getSessionUser } from "@/lib/auth/session";
import { managedCommitteeIds } from "@/lib/tournaments/access";
import { duplicateFormSchema, tournamentFormSchema } from "@/lib/tournaments/forms";
import { randomSlugSuffix } from "@/lib/tournaments/suffix";
import { createServerSupabase } from "@/lib/supabase/server";
import { isArchitect } from "@/lib/auth/session-model";

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

type DbError = { code?: string; message?: string } | null;

function isSlugConflict(error: DbError): boolean {
  return rpcErrorCode(error) === "SLUG_TAKEN" || error?.code === "23505";
}

function failureCode(error: NonNullable<DbError>): string {
  const code = rpcErrorCode(error);
  if (code) return code;
  return error.code === "42501" ? "FORBIDDEN" : "inconnue";
}

export async function createTournament(formData: FormData) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  const back = "/espace/tournois/nouveau";

  const parsed = tournamentFormSchema.safeParse({
    committeeId: str(formData, "committeeId"),
    name: str(formData, "name"),
    eventType: str(formData, "eventType"),
    startsOn: str(formData, "startsOn"),
    endsOn: str(formData, "endsOn"),
    location: str(formData, "location"),
    description: str(formData, "description"),
    nationalQualifier: str(formData, "nationalQualifier"),
  });
  if (!parsed.success) redirect(`${back}?erreur=INVALID_FORM`);
  const v = parsed.data;

  // Comité : celui choisi, ou l'unique comité du chargé. La RLS tranche en dernier ressort.
  const managed = managedCommitteeIds(user);
  const committeeId = v.committeeId ?? (!isArchitect(user) && managed.length === 1 ? managed[0] : null);
  if (!committeeId) redirect(`${back}?erreur=INVALID_FORM`);

  const supabase = await createServerSupabase();
  const [{ data: program }, { data: season }] = await Promise.all([
    supabase.from("programs").select("id").eq("slug", "ufostreet").maybeSingle(),
    supabase.from("seasons").select("id").eq("is_current", true).maybeSingle(),
  ]);
  if (!program) redirect(`${back}?erreur=NO_PROGRAM`);
  if (!season) redirect(`${back}?erreur=NO_CURRENT_SEASON`);

  let lastError: NonNullable<DbError> | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase
      .from("tournaments")
      .insert({
        committee_id: committeeId,
        program_id: program.id,
        season_id: season.id,
        slug: tournamentSlug(v.name, v.startsOn, randomSlugSuffix()),
        name: v.name,
        event_type: v.eventType,
        starts_on: v.startsOn,
        ends_on: v.endsOn,
        location: v.location,
        description: v.description,
        status: "draft",
        settings: { ...defaultSettings(v.eventType), nationalQualifier: v.nationalQualifier },
        finals: DEFAULT_FINALS,
      })
      .select("id")
      .single();
    if (!error && data) {
      revalidatePath("/espace/tournois");
      redirect(`/espace/tournois/${data.id}/infos`);
    }
    lastError = error;
    if (!isSlugConflict(error)) break;
  }
  const code = lastError ? failureCode(lastError) : "inconnue";
  redirect(`${back}?erreur=${encodeURIComponent(code)}`);
}

export async function duplicateTournament(formData: FormData) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  const back = "/espace/tournois";

  const sourceId = z.string().uuid().safeParse(str(formData, "sourceId"));
  const parsed = duplicateFormSchema.safeParse({
    name: str(formData, "name"),
    startsOn: str(formData, "startsOn"),
    endsOn: str(formData, "endsOn"),
  });
  if (!sourceId.success || !parsed.success) redirect(`${back}?erreur=INVALID_FORM`);
  const v = parsed.data;

  const supabase = await createServerSupabase();
  let lastError: NonNullable<DbError> | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await supabase.rpc("duplicate_tournament", {
      p_source_id: sourceId.data,
      p_name: v.name,
      p_starts_on: v.startsOn,
      p_ends_on: v.endsOn,
      p_slug: tournamentSlug(v.name, v.startsOn, randomSlugSuffix()),
    });
    if (!error && typeof data === "string") {
      revalidatePath("/espace/tournois");
      redirect(`/espace/tournois/${data}/infos`);
    }
    lastError = error;
    if (!isSlugConflict(error)) break;
  }
  const code = lastError ? failureCode(lastError) : "inconnue";
  redirect(`${back}?erreur=${encodeURIComponent(code)}`);
}

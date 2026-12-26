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
import { visualPath } from "@/lib/visuals/paths";
import { saveStructure } from "@/app/(tournoi)/espace/tournois/[id]/visuals-actions";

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

/**
 * Duplication : le logo de structure de la source est recopié (copie du fichier dans le dossier du
 * nouveau tournoi, supprimer l'un n'efface pas l'autre). false si la copie ou l'enregistrement échoue :
 * le tournoi reste dupliqué, sans logo. Le nom de structure est déjà recopié par la base.
 */
async function copyStructureLogo(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  sourceId: string,
  newId: string,
): Promise<boolean> {
  const { data: source } = await supabase
    .from("tournaments")
    .select("structure_logo_path, structure_name")
    .eq("id", sourceId)
    .maybeSingle();
  const from = (source as { structure_logo_path: string | null } | null)?.structure_logo_path;
  if (!from) return true;
  const to = visualPath(newId, "logo", Date.now());
  const bucket = supabase.storage.from("tournament-assets");
  const { error } = await bucket.copy(from, to);
  if (error) {
    console.error("Copie du logo de structure impossible", from, error);
    return false;
  }
  const name = (source as { structure_name: string | null }).structure_name;
  const saved = await saveStructure(newId, { logoPath: to, name });
  if (!saved.ok) {
    const { error: removeError } = await bucket.remove([to]);
    if (removeError) console.error("Impossible de supprimer le logo copié", to, removeError);
    return false;
  }
  return true;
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
      const logoCopied = await copyStructureLogo(supabase, sourceId.data, data);
      revalidatePath("/espace/tournois");
      redirect(`/espace/tournois/${data}/infos${logoCopied ? "" : "?erreur=LOGO_COPY_FAILED"}`);
    }
    lastError = error;
    if (!isSlugConflict(error)) break;
  }
  const code = lastError ? failureCode(lastError) : "inconnue";
  redirect(`${back}?erreur=${encodeURIComponent(code)}`);
}

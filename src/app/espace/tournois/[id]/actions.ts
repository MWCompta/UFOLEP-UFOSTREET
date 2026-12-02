"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canTransition } from "@/domain/tournament/status";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { statusFormSchema, tournamentDetailsSchema } from "@/lib/tournaments/forms";
import { createServerSupabase } from "@/lib/supabase/server";

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function failureCode(error: { code?: string; message?: string }): string {
  const code = rpcErrorCode(error);
  if (code) return code;
  return error.code === "42501" ? "FORBIDDEN" : "inconnue";
}

export async function updateTournamentInfos(formData: FormData) {
  const id = str(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/infos`;

  const parsed = tournamentDetailsSchema.safeParse({
    name: str(formData, "name"),
    eventType: str(formData, "eventType"),
    startsOn: str(formData, "startsOn"),
    endsOn: str(formData, "endsOn"),
    location: str(formData, "location"),
    description: str(formData, "description"),
  });
  if (!parsed.success) redirect(`${back}?erreur=INVALID_FORM`);
  const v = parsed.data;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({
      name: v.name,
      event_type: v.eventType,
      starts_on: v.startsOn,
      ends_on: v.endsOn,
      location: v.location,
      description: v.description,
    })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(failureCode(error))}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath("/espace/tournois", "layout");
  redirect(`${back}?ok=1`);
}

export async function changeTournamentStatus(formData: FormData) {
  const id = str(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/infos`;

  const target = statusFormSchema.safeParse(str(formData, "status"));
  if (!target.success) redirect(`${back}?erreur=INVALID_STATUS`);
  if (!canTransition(tournament.status, target.data)) redirect(`${back}?erreur=INVALID_STATUS_TRANSITION`);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ status: target.data })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(failureCode(error))}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath("/espace/tournois", "layout");
  redirect(`${back}?ok=1`);
}

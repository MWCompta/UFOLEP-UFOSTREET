"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { finalsConfigSchema } from "@/domain/tournament/finals";
import { tournamentSettingsSchema } from "@/domain/tournament/settings";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { formatFormInput, formatFormSchema } from "@/lib/tournaments/forms";

export async function saveFormat(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/format`;

  const form = formatFormSchema.safeParse(formatFormInput(formData));
  if (!form.success) redirect(`${back}?erreur=INVALID_FORM`);
  const v = form.data;

  const finals = finalsConfigSchema.safeParse({
    format: v.finalsFormat,
    qualifiers: v.qualifiers,
    seeding: v.seeding,
    thirdPlace: v.thirdPlace,
    placementMatches: v.placementMatches,
    tieBreak: v.tieBreak,
  });
  const settings = tournamentSettingsSchema.safeParse({
    ...tournament.settings,
    defaultDurationMinutes: v.defaultDurationMinutes,
    ruptures: v.ruptures,
    storyChallenge: v.storyChallenge,
    coachCards: v.coachCards,
    forfeitPoints: v.forfeitPoints,
    tieBreakers: v.tieBreakers,
    configured: { ...tournament.settings.configured, format: true },
  });
  if (!finals.success || !settings.success) redirect(`${back}?erreur=INVALID_SETTINGS`);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ finals: finals.data, settings: settings.data })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue"))}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath(`/espace/tournois/${tournament.id}`, "layout");
  redirect(`${back}?ok=1`);
}

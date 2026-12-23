"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { finalsConfigSchema, neutralizeFinals } from "@/domain/tournament/finals";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { mergeSettings } from "@/lib/tournaments/merge-settings";
import { formatFormInput, formatFormSchema } from "@/lib/tournaments/forms";

export async function saveFormat(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/format`;

  const form = formatFormSchema.safeParse(formatFormInput(formData));
  if (!form.success) redirect(`${back}?erreur=INVALID_FORM`);
  const v = form.data;

  // Les réglages sans objet pour le format choisi sont neutralisés côté serveur.
  const finals = finalsConfigSchema.safeParse(
    neutralizeFinals({
      format: v.finalsFormat,
      qualifiers: v.qualifiers,
      seeding: v.seeding,
      thirdPlace: v.thirdPlace,
      placementMatches: v.placementMatches,
      tieBreak: v.tieBreak,
      // Les gabarits ne se modifient pas encore ici : on conserve ceux du tournoi.
      templates: tournament.finals.templates,
    }),
  );
  const merged = mergeSettings(tournament, {
    defaultDurationMinutes: v.defaultDurationMinutes,
    ruptures: v.ruptures,
    storyChallenge: v.storyChallenge,
    coachCards: v.coachCards,
    forfeitPoints: v.forfeitPoints,
    forfeitScore: v.forfeitScore,
    scoringBy: v.scoringBy,
    tieBreakers: v.tieBreakers,
    configured: { ...tournament.settings.configured, format: true },
  });
  if (!merged.ok) redirect(`${back}?erreur=${merged.code}`);
  if (!finals.success) redirect(`${back}?erreur=INVALID_SETTINGS`);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ finals: finals.data, settings: merged.settings })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue"))}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath(`/espace/tournois/${tournament.id}`, "layout");
  redirect(`${back}?ok=1`);
}

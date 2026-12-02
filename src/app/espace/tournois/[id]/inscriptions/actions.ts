"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { tournamentSettingsSchema } from "@/domain/tournament/settings";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { registrationFormSchema } from "@/lib/tournaments/forms";

const REGISTRATION_FIELDS = [
  "online",
  "closesAt",
  "maxTeams",
  "waitlist",
  "minPlayers",
  "maxPlayers",
  "requireImageConsent",
  "requireAffiliation",
  "requireReferentPhone",
] as const;

export async function saveRegistration(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/inscriptions`;

  const form = registrationFormSchema.safeParse(
    Object.fromEntries(REGISTRATION_FIELDS.map((f) => [f, String(formData.get(f) ?? "")])),
  );
  if (!form.success) redirect(`${back}?erreur=INVALID_FORM`);

  const settings = tournamentSettingsSchema.safeParse({
    ...tournament.settings,
    registration: form.data,
    configured: { ...tournament.settings.configured, registration: true },
  });
  if (!settings.success) redirect(`${back}?erreur=INVALID_SETTINGS`);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ settings: settings.data })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue"))}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath(`/espace/tournois/${tournament.id}`, "layout");
  redirect(`${back}?ok=1`);
}

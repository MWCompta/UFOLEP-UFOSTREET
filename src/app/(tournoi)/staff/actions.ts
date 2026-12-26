"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SubmitResult } from "@/app/(tournoi)/t/[slug]/(pages)/inscription/actions";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { settleForfeitDuels } from "@/lib/results/save";
import { registrationFormErrorCode, registrationFormSchema, toRpcPayload } from "@/lib/registration/forms";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

const uuid = z.string().uuid();

function errorCode(error: { code?: string; message?: string }): string {
  return rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue");
}

async function changeStatus(rpc: "check_in_team", formData: FormData) {
  const teamId = uuid.safeParse(String(formData.get("teamId") ?? ""));
  if (!teamId.success) redirect("/staff?erreur=FORBIDDEN");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc(rpc, { p_team_id: teamId.data });
  revalidatePath("/staff");
  redirect(error ? `/staff?erreur=${encodeURIComponent(errorCode(error))}` : "/staff?ok=1");
}

export async function checkInTeam(formData: FormData) {
  await changeStatus("check_in_team", formData);
}

/**
 * Forfait (accueil) : `mark_forfeit`, puis, comme le forfait de journée de la table,
 * résultat complet de chaque duel à venir quand la session a le droit de saisir
 * (staff complet) ; sinon les rencontres gardent le forfait pré-coché.
 */
export async function forfeitTeam(formData: FormData) {
  const teamId = uuid.safeParse(String(formData.get("teamId") ?? ""));
  const tournamentId = uuid.safeParse(String(formData.get("tournamentId") ?? ""));
  if (!teamId.success || !tournamentId.success) redirect("/staff?erreur=FORBIDDEN");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("mark_forfeit", { p_team_id: teamId.data });
  const matchIds = z.array(z.string()).safeParse(data ?? []);
  if (!error) await settleForfeitDuels(supabase, tournamentId.data, teamId.data, matchIds.success ? matchIds.data : []);
  revalidatePath("/staff", "layout");
  // `ok=forfait` : rappel de recalculer le planning, sur le panneau de ce tournoi.
  redirect(
    error
      ? `/staff?erreur=${encodeURIComponent(errorCode(error))}`
      : `/staff?ok=forfait&t=${encodeURIComponent(tournamentId.data)}`,
  );
}

/** Inscription sur place (accueil) : la RPC fait foi (droits staff actifs, tournoi ouvert, validations). */
export async function addOnsiteTeam(tournamentId: string, input: unknown): Promise<SubmitResult> {
  const fail = (code: string): SubmitResult => ({ ok: false, code, message: tournamentErrorMessage(code) });
  if (!uuid.safeParse(tournamentId).success) return fail("FORBIDDEN");

  const supabase = await createServerSupabase();
  const { data: row } = await supabase.from("tournaments").select(TOURNAMENT_COLUMNS).eq("id", tournamentId).maybeSingle();
  if (!row) return fail("FORBIDDEN");
  const tournament = toTournamentRow(row as Record<string, unknown>);
  if (!tournament.settingsValid) return fail("INVALID_SETTINGS");

  const parsed = registrationFormSchema(tournament.settings.registration).safeParse(input);
  if (!parsed.success) return fail(registrationFormErrorCode(parsed.error));

  const { data, error } = await supabase.rpc("add_onsite_team", {
    p_tournament_id: tournament.id,
    p_idempotency_key: parsed.data.idempotencyKey,
    ...toRpcPayload(parsed.data),
  });
  if (error) return fail(errorCode(error));
  const result = data as { status?: string; reference?: string } | null;
  if (!result?.reference || !result.status) return fail("");
  revalidatePath("/staff");
  return { ok: true, reference: result.reference, status: result.status };
}

/** Fin de session sur un téléphone partagé. */
export async function staffSignOut() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/");
}

"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { SubmitResult } from "@/app/(tournoi)/t/[slug]/(pages)/inscription/actions";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { registrationFormErrorCode, registrationFormSchema, toRpcPayload } from "@/lib/registration/forms";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import {
  bonusPointsSchema,
  buildPlayerUpdate,
  playerEditSchema,
  TEAM_STATUSES,
  teamEditSchema,
  teamReferentSchema,
} from "@/lib/tournaments/teams";

const uuid = z.string().uuid();
const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

/** Code d'erreur d'une réponse Supabase (RPC métier ou refus de droits). */
function errorCode(error: { code?: string; message?: string }): string {
  return rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue");
}

function listPath(tournamentId: string) {
  return `/espace/tournois/${tournamentId}/equipes`;
}

/** Redirige vers `path` avec le code d'erreur ou le message de réussite. */
function done(tournamentId: string, path: string, error?: string): never {
  revalidatePath(listPath(tournamentId), "layout");
  redirect(error ? `${path}?erreur=${encodeURIComponent(error)}` : `${path}?ok=1`);
}

/** Retour : fiche équipe si `teamId` valide et `from=fiche`, sinon liste. */
function backPath(tournamentId: string, formData: FormData): string {
  const teamId = text(formData, "teamId");
  return text(formData, "from") === "fiche" && uuid.safeParse(teamId).success
    ? `${listPath(tournamentId)}/${teamId}`
    : listPath(tournamentId);
}

/** L'équipe appartient-elle bien au tournoi de l'URL ? (lecture sous RLS) */
async function teamInTournament(tournamentId: string, teamId: string): Promise<boolean> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.from("teams").select("id").eq("id", teamId).eq("tournament_id", tournamentId).maybeSingle();
  return data !== null;
}

export async function setTeamStatus(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const back = backPath(tournament.id, formData);
  const teamId = uuid.safeParse(text(formData, "teamId"));
  const status = z.enum(TEAM_STATUSES).safeParse(text(formData, "status"));
  if (!teamId.success || !status.success) done(tournament.id, back, "INVALID_STATUS");
  if (!(await teamInTournament(tournament.id, teamId.data))) done(tournament.id, listPath(tournament.id), "FORBIDDEN");

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("set_team_status", { p_team_id: teamId.data, p_status: status.data });
  done(tournament.id, back, error ? errorCode(error) : undefined);
}

export async function promoteWaitlist(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("promote_waitlist", { p_tournament_id: tournament.id });
  done(tournament.id, listPath(tournament.id), error ? errorCode(error) : undefined);
}

export async function waiveEligibility(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const teamId = uuid.safeParse(text(formData, "teamId"));
  const playerId = uuid.safeParse(text(formData, "playerId"));
  if (!teamId.success || !playerId.success) done(tournament.id, listPath(tournament.id), "FORBIDDEN");
  const back = `${listPath(tournament.id)}/${teamId.data}`;
  if (!(await teamInTournament(tournament.id, teamId.data))) done(tournament.id, listPath(tournament.id), "FORBIDDEN");

  const supabase = await createServerSupabase();
  const { data: owned } = await supabase
    .from("players")
    .select("id")
    .eq("id", playerId.data)
    .eq("team_id", teamId.data)
    .maybeSingle();
  if (!owned) done(tournament.id, back, "FORBIDDEN");
  const { error } = await supabase.rpc("waive_eligibility", {
    p_player_id: playerId.data,
    p_reason: text(formData, "reason"),
  });
  done(tournament.id, back, error ? errorCode(error) : undefined);
}

export async function saveBonusPoints(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const teamId = uuid.safeParse(text(formData, "teamId"));
  const bonus = bonusPointsSchema.safeParse(text(formData, "bonusPoints"));
  if (!teamId.success || !bonus.success) done(tournament.id, listPath(tournament.id), "INVALID_FORM");
  const back = `${listPath(tournament.id)}/${teamId.data}`;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("teams")
    .update({ bonus_points: bonus.data })
    .eq("id", teamId.data)
    .eq("tournament_id", tournament.id)
    .select("id");
  if (error) done(tournament.id, back, errorCode(error));
  done(tournament.id, back, data && data.length > 0 ? undefined : "FORBIDDEN");
}

export async function saveTeam(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const teamId = uuid.safeParse(text(formData, "teamId"));
  if (!teamId.success) done(tournament.id, listPath(tournament.id), "FORBIDDEN");
  const back = `${listPath(tournament.id)}/${teamId.data}`;

  const form = teamEditSchema.safeParse({
    name: text(formData, "name"),
    categoryId: text(formData, "categoryId"),
    organization: text(formData, "organization"),
  });
  if (!form.success) done(tournament.id, back, "INVALID_FORM");

  const supabase = await createServerSupabase();
  const { data: current } = await supabase
    .from("teams")
    .select("registered_via")
    .eq("id", teamId.data)
    .eq("tournament_id", tournament.id)
    .maybeSingle();
  if (!current) done(tournament.id, back, "FORBIDDEN");

  // Une équipe formée à partir des joueur·ses seul·es n'a pas de référent·e : on n'y touche pas.
  let referent: { referent_name: string; referent_email: string; referent_phone: string | null } | undefined;
  if (current.registered_via !== "free_agents") {
    const r = teamReferentSchema.safeParse({
      referentName: text(formData, "referentName"),
      referentEmail: text(formData, "referentEmail"),
      referentPhone: text(formData, "referentPhone"),
    });
    if (!r.success) done(tournament.id, back, "INVALID_FORM");
    referent = {
      referent_name: r.data.referentName,
      referent_email: r.data.referentEmail.toLowerCase(),
      referent_phone: r.data.referentPhone === "" ? null : r.data.referentPhone,
    };
  }

  const t = form.data;
  const { data, error } = await supabase
    .from("teams")
    .update({
      name: t.name,
      category_id: t.categoryId,
      organization: t.organization,
      ...referent,
    })
    .eq("id", teamId.data)
    .eq("tournament_id", tournament.id)
    .select("id");
  // Index unique (tournoi, nom) : 23505 => nom déjà pris.
  if (error) done(tournament.id, back, error.code === "23505" ? "TEAM_NAME_TAKEN" : errorCode(error));
  done(tournament.id, back, data && data.length > 0 ? undefined : "FORBIDDEN");
}

export async function savePlayer(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const teamId = uuid.safeParse(text(formData, "teamId"));
  const playerId = uuid.safeParse(text(formData, "playerId"));
  if (!teamId.success || !playerId.success) done(tournament.id, listPath(tournament.id), "FORBIDDEN");
  const back = `${listPath(tournament.id)}/${teamId.data}`;

  const form = playerEditSchema.safeParse({
    lastName: text(formData, "lastName"),
    firstName: text(formData, "firstName"),
    birthDate: text(formData, "birthDate"),
    gender: text(formData, "gender"),
    streetNumber: text(formData, "streetNumber"),
    street: text(formData, "street"),
    postalCode: text(formData, "postalCode"),
    city: text(formData, "city"),
    parentalConsent: text(formData, "parentalConsent"),
    imageConsent: text(formData, "imageConsent"),
    affiliation: text(formData, "affiliation"),
    licenceNumber: text(formData, "licenceNumber"),
  });
  if (!form.success) done(tournament.id, back, "INVALID_PLAYER");

  if (!(await teamInTournament(tournament.id, teamId.data))) done(tournament.id, listPath(tournament.id), "FORBIDDEN");
  const supabase = await createServerSupabase();
  const { data: stored } = await supabase
    .from("players")
    .select("street_number, street, postal_code, city")
    .eq("id", playerId.data)
    .eq("team_id", teamId.data)
    .maybeSingle();
  if (!stored) done(tournament.id, back, "FORBIDDEN");
  const { data, error } = await supabase
    .from("players")
    .update(buildPlayerUpdate(stored, form.data))
    .eq("id", playerId.data)
    .eq("team_id", teamId.data)
    .select("id");
  if (error) done(tournament.id, back, errorCode(error));
  done(tournament.id, back, data && data.length > 0 ? undefined : "FORBIDDEN");
}

/**
 * Inscription manuelle d'une équipe par le chargé (session connectée, RPC add_onsite_team :
 * statut « présente » directement). Pas de champ piège ni de limitation de débit.
 */
export async function addTeamManually(tournamentId: string, input: unknown): Promise<SubmitResult> {
  const fail = (code: string): SubmitResult => ({ ok: false, code, message: tournamentErrorMessage(code) });
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!tournament.settingsValid) return fail("INVALID_SETTINGS");

  const parsed = registrationFormSchema(tournament.settings.registration).safeParse(input);
  if (!parsed.success) return fail(registrationFormErrorCode(parsed.error));

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("add_onsite_team", {
    p_tournament_id: tournament.id,
    p_idempotency_key: parsed.data.idempotencyKey,
    ...toRpcPayload(parsed.data),
  });
  if (error) return fail(errorCode(error));
  const result = data as { status?: string; reference?: string } | null;
  if (!result?.reference || !result.status) return fail("");
  revalidatePath(listPath(tournament.id), "layout");
  return { ok: true, reference: result.reference, status: result.status };
}

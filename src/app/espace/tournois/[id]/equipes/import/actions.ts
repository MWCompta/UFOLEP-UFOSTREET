"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { importTeamsSchema, MAX_IMPORT_TEAMS } from "@/lib/registration/excel-template";
import { registrationFormSchema, toRpcPayload } from "@/lib/registration/forms";
import { describeFormIssues, importRpcError, teamError } from "@/lib/registration/import-errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

const MAX_SKIPPED_SHOWN = 20;

export type ImportResult = { ok: false; errors: string[] };

/**
 * Import des équipes lues dans le modèle Excel (lecture faite dans le navigateur) :
 * le serveur revalide chaque équipe avec les règles du formulaire public, rassemble
 * toutes les erreurs, puis appelle import_teams (tout ou rien). Succès : redirection.
 */
export async function importTeams(tournamentId: string, input: unknown, attested: boolean): Promise<ImportResult> {
  const fail = (...errors: string[]): ImportResult => ({ ok: false, errors });
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!tournament.settingsValid) return fail(tournamentErrorMessage("INVALID_SETTINGS"));
  if (attested !== true) return fail(tournamentErrorMessage("CONSENT_ATTESTATION_REQUIRED"));

  const parsedInput = importTeamsSchema.safeParse(input);
  if (!parsedInput.success) {
    return fail(
      Array.isArray(input) && input.length > MAX_IMPORT_TEAMS
        ? tournamentErrorMessage("TOO_MANY_TEAMS")
        : tournamentErrorMessage("INVALID_FORM"),
    );
  }
  if (parsedInput.data.length === 0) return fail("Aucune équipe à importer.");

  const schema = registrationFormSchema(tournament.settings.registration);
  const errors: string[] = [];
  const teams: { team: unknown; players: unknown }[] = [];
  for (const t of parsedInput.data) {
    const parsed = schema.safeParse({
      idempotencyKey: randomUUID(),
      contact_fax: "",
      team: {
        name: t.name,
        categoryId: t.categoryId,
        organization: t.organization,
        referentName: t.referentName,
        referentEmail: t.referentEmail,
        referentPhone: t.referentPhone,
        consentAttestation: true,
      },
      players: t.players.map((p) => ({ ...p, banId: "" })),
    });
    if (!parsed.success) {
      errors.push(teamError(t.name, describeFormIssues(parsed.error)));
      continue;
    }
    const { p_team, p_players } = toRpcPayload(parsed.data);
    teams.push({ team: p_team, players: p_players });
  }
  if (errors.length > 0) return fail(...errors);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("import_teams", { p_tournament_id: tournament.id, p_teams: teams });
  if (error) {
    const message = rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "");
    return fail(importRpcError(message, error.details));
  }

  const path = `/espace/tournois/${tournament.id}/equipes`;
  revalidatePath(path, "layout");
  const outcome = data as { created?: number; skipped?: string[] } | null;
  const query = new URLSearchParams({ importees: String(outcome?.created ?? 0) });
  const skipped = outcome?.skipped ?? [];
  for (const name of skipped.slice(0, MAX_SKIPPED_SHOWN)) query.append("ignorees", name);
  if (skipped.length > MAX_SKIPPED_SHOWN) query.set("autres", String(skipped.length - MAX_SKIPPED_SHOWN));
  redirect(`${path}?${query.toString()}`);
}

"use server";

import { headers } from "next/headers";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { clientIpHash } from "@/lib/registration/client-ip";
import { registrationFormSchema, toRpcPayload } from "@/lib/registration/forms";
import { createServerSupabase } from "@/lib/supabase/server";
import { toTournamentRow, TOURNAMENT_COLUMNS } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export type SubmitResult =
  | { ok: true; reference: string; status: "pending" | "waitlisted" | "confirmed" }
  | { ok: false; code: string; message: string };

const fail = (code: string): SubmitResult => ({ ok: false, code, message: tournamentErrorMessage(code) });

/**
 * Inscription en ligne d'une équipe. Ordre : champ piège, limitation de débit
 * (par IP hachée et par tournoi), validation selon les réglages du tournoi, RPC.
 * La RPC reste l'autorité (fenêtre d'inscription, capacité, consentements).
 */
export async function submitRegistration(slug: string, input: unknown): Promise<SubmitResult> {
  if (typeof slug !== "string" || !/^[a-z0-9-]{3,80}$/.test(slug)) return fail("REGISTRATION_CLOSED");
  if (typeof input !== "object" || input === null) return fail("INVALID_FORM");
  const website = (input as { website?: unknown }).website;
  if (typeof website !== "string" || website !== "") return fail("INVALID_FORM");

  const supabase = await createServerSupabase();

  const ipHash = await clientIpHash(await headers(), process.env.RATE_LIMIT_SALT);
  const { data: allowed, error: rateError } = await supabase.rpc("check_registration_rate", {
    p_ip_hash: ipHash,
    p_slug: slug,
  });
  if (rateError) return fail("");
  if (allowed !== true) return fail("RATE_LIMITED");

  const { data: row } = await supabase
    .from("tournaments")
    .select(TOURNAMENT_COLUMNS)
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (!row) return fail("REGISTRATION_CLOSED");
  const tournament = toTournamentRow(row as Record<string, unknown>);
  if (!tournament.settingsValid) return fail("REGISTRATION_CLOSED");

  const parsed = registrationFormSchema(tournament.settings.registration).safeParse(input);
  if (!parsed.success) return fail("INVALID_FORM");

  const { data, error } = await supabase.rpc("submit_team_registration", {
    p_tournament_slug: slug,
    p_idempotency_key: parsed.data.idempotencyKey,
    ...toRpcPayload(parsed.data),
  });
  if (error) return fail(rpcErrorCode(error));
  const result = data as { status?: string; reference?: string } | null;
  if (!result?.reference || !result.status) return fail("");
  return { ok: true, reference: result.reference, status: result.status as "pending" | "waitlisted" | "confirmed" };
}

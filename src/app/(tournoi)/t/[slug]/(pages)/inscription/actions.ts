"use server";

import { headers } from "next/headers";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { clientIpHash } from "@/lib/registration/client-ip";
import {
  registrationFormErrorCode,
  registrationFormSchema,
  soloFormErrorCode,
  soloFormSchema,
  toRpcPayload,
  toSoloRpcPayload,
} from "@/lib/registration/forms";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { toTournamentRow, TOURNAMENT_COLUMNS, type TournamentRow } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export type SubmitResult =
  | { ok: true; reference: string; status: string }
  | { ok: false; code: string; message: string };

const fail = (code: string): SubmitResult => ({ ok: false, code, message: tournamentErrorMessage(code) });

type Prepared = { admin: ReturnType<typeof createAdminSupabase>; tournament: TournamentRow; ipHash: string };

/**
 * Étapes communes aux inscriptions publiques : adresse du tournoi, forme de l'envoi,
 * champ piège, empreinte d'IP, tournoi publié aux réglages lisibles.
 */
async function preparePublicSubmission(slug: string, input: unknown): Promise<Prepared | SubmitResult> {
  if (typeof slug !== "string" || !/^[a-z0-9-]{3,80}$/.test(slug)) return fail("REGISTRATION_CLOSED");
  if (typeof input !== "object" || input === null) return fail("INVALID_FORM");
  const trap = (input as { contact_fax?: unknown }).contact_fax;
  if (typeof trap !== "string" || trap !== "") {
    console.warn("Inscription rejetée : champ piège rempli", { slug });
    return fail("INVALID_FORM");
  }

  let ipHash: string;
  try {
    ipHash = await clientIpHash(await headers(), process.env.RATE_LIMIT_SALT);
  } catch (e) {
    console.error("Limitation de débit indisponible", e instanceof Error ? e.message : e);
    return fail("");
  }

  const admin = createAdminSupabase();
  const { data: row } = await admin
    .from("tournaments")
    .select(TOURNAMENT_COLUMNS)
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (!row) return fail("REGISTRATION_CLOSED");
  const tournament = toTournamentRow(row as Record<string, unknown>);
  if (!tournament.settingsValid) return fail("REGISTRATION_CLOSED");
  return { admin, tournament, ipHash };
}

/** Limite d'envois (par IP hachée et par tournoi), comptée seulement après validation. */
async function checkRate({ admin, ipHash }: Prepared, slug: string): Promise<SubmitResult | null> {
  const { data: allowed, error } = await admin.rpc("check_registration_rate", { p_ip_hash: ipHash, p_slug: slug });
  if (error) return fail(rpcErrorCode(error));
  return allowed === true ? null : fail("RATE_LIMITED");
}

function toSubmitResult(data: unknown, error: { message?: string; code?: string } | null): SubmitResult {
  if (error) return fail(rpcErrorCode(error));
  const result = data as { status?: string; reference?: string } | null;
  if (!result?.reference || !result.status) return fail("");
  return { ok: true, reference: result.reference, status: result.status };
}

const isFailure = (p: Prepared | SubmitResult): p is SubmitResult => "ok" in p;

/**
 * Inscription en ligne d'une équipe. Les RPC d'inscription et de limitation de débit
 * ne sont exécutables que par le rôle de service : tout passe par cette action.
 * La RPC reste l'autorité (fenêtre d'inscription, capacité, consentements).
 */
export async function submitRegistration(slug: string, input: unknown): Promise<SubmitResult> {
  const prep = await preparePublicSubmission(slug, input);
  if (isFailure(prep)) return prep;
  const parsed = registrationFormSchema(prep.tournament.settings.registration).safeParse(input);
  if (!parsed.success) return fail(registrationFormErrorCode(parsed.error));
  const limited = await checkRate(prep, slug);
  if (limited) return limited;

  const { data, error } = await prep.admin.rpc("submit_team_registration", {
    p_tournament_slug: slug,
    p_idempotency_key: parsed.data.idempotencyKey,
    ...toRpcPayload(parsed.data),
  });
  return toSubmitResult(data, error);
}

/** Inscription en ligne d'un·e joueur·se seul·e : mêmes protections que l'équipe. */
export async function submitSoloRegistration(slug: string, input: unknown): Promise<SubmitResult> {
  const prep = await preparePublicSubmission(slug, input);
  if (isFailure(prep)) return prep;
  const parsed = soloFormSchema(prep.tournament.settings.registration, prep.tournament.starts_on).safeParse(input);
  if (!parsed.success) return fail(soloFormErrorCode(parsed.error));
  const limited = await checkRate(prep, slug);
  if (limited) return limited;

  const { data, error } = await prep.admin.rpc("submit_free_agent", {
    p_tournament_slug: slug,
    p_idempotency_key: parsed.data.idempotencyKey,
    ...toSoloRpcPayload(parsed.data),
  });
  return toSubmitResult(data, error);
}

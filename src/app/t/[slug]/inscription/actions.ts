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
import { toTournamentRow, TOURNAMENT_COLUMNS } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export type SubmitResult =
  | { ok: true; reference: string; status: string }
  | { ok: false; code: string; message: string };

const fail = (code: string): SubmitResult => ({ ok: false, code, message: tournamentErrorMessage(code) });

/**
 * Inscription en ligne d'une équipe. Les RPC d'inscription et de limitation de débit
 * ne sont exécutables que par le rôle de service : tout passe par cette action.
 * Ordre : champ piège, tournoi et validation selon ses réglages, limitation de débit
 * (par IP hachée et par tournoi ; une tentative n'est comptée qu'après validation),
 * RPC. La RPC reste l'autorité (fenêtre d'inscription, capacité, consentements).
 */
export async function submitRegistration(slug: string, input: unknown): Promise<SubmitResult> {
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

  const parsed = registrationFormSchema(tournament.settings.registration).safeParse(input);
  if (!parsed.success) return fail(registrationFormErrorCode(parsed.error));

  const { data: allowed, error: rateError } = await admin.rpc("check_registration_rate", {
    p_ip_hash: ipHash,
    p_slug: slug,
  });
  if (rateError) return fail(rpcErrorCode(rateError));
  if (allowed !== true) return fail("RATE_LIMITED");

  const { data, error } = await admin.rpc("submit_team_registration", {
    p_tournament_slug: slug,
    p_idempotency_key: parsed.data.idempotencyKey,
    ...toRpcPayload(parsed.data),
  });
  if (error) return fail(rpcErrorCode(error));
  const result = data as { status?: string; reference?: string } | null;
  if (!result?.reference || !result.status) return fail("");
  return { ok: true, reference: result.reference, status: result.status };
}

/**
 * Inscription en ligne d'un·e joueur·se seul·e : mêmes protections que l'inscription
 * d'équipe (champ piège, validation selon les réglages, limite d'envois par IP hachée
 * et par tournoi, RPC service_role qui reste l'autorité).
 */
export async function submitSoloRegistration(slug: string, input: unknown): Promise<SubmitResult> {
  if (typeof slug !== "string" || !/^[a-z0-9-]{3,80}$/.test(slug)) return fail("REGISTRATION_CLOSED");
  if (typeof input !== "object" || input === null) return fail("INVALID_FORM");
  const trap = (input as { contact_fax?: unknown }).contact_fax;
  if (typeof trap !== "string" || trap !== "") {
    console.warn("Inscription individuelle rejetée : champ piège rempli", { slug });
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

  const parsed = soloFormSchema(tournament.settings.registration, tournament.starts_on).safeParse(input);
  if (!parsed.success) return fail(soloFormErrorCode(parsed.error));

  const { data: allowed, error: rateError } = await admin.rpc("check_registration_rate", {
    p_ip_hash: ipHash,
    p_slug: slug,
  });
  if (rateError) return fail(rpcErrorCode(rateError));
  if (allowed !== true) return fail("RATE_LIMITED");

  const { data, error } = await admin.rpc("submit_free_agent", {
    p_tournament_slug: slug,
    p_idempotency_key: parsed.data.idempotencyKey,
    ...toSoloRpcPayload(parsed.data),
  });
  if (error) return fail(rpcErrorCode(error));
  const result = data as { status?: string; reference?: string } | null;
  if (!result?.reference || !result.status) return fail("");
  return { ok: true, reference: result.reference, status: result.status };
}

"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { generateStaffToken, hashStaffToken } from "@/domain/staff/token";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { appBaseUrl } from "@/lib/app-url";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { parisLocalToIso } from "@/lib/tournaments/paris-time";
import { defaultStaffExpiry, REVEAL_COOKIE, REVEAL_TTL_SECONDS, STAFF_ROLES } from "@/lib/tournaments/staff";

const uuid = z.string().uuid();
const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

function staffPath(tournamentId: string) {
  return `/espace/tournois/${tournamentId}/staff`;
}

function fail(tournamentId: string, code: string): never {
  redirect(`${staffPath(tournamentId)}?erreur=${encodeURIComponent(code)}`);
}

function errorCode(error: { code?: string; message?: string }): string {
  return rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue");
}

/**
 * Crée un accès : seule l'empreinte part en base ; le jeton en clair est déposé dans un cookie
 * httpOnly de très courte durée (jamais dans l'URL ni dans un journal), lu une fois par la page.
 */
export async function createStaffAccess(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);

  const role = z.enum(STAFF_ROLES).safeParse(text(formData, "role"));
  const label = text(formData, "label").trim();
  const workshopIds = formData.getAll("workshopIds").map(String);
  if (!role.success || label === "" || !workshopIds.every((w) => uuid.safeParse(w).success)) {
    fail(tournament.id, "INVALID_FORM");
  }
  if (!appBaseUrl(process.env)) fail(tournament.id, "APP_URL_MISSING");

  const expiresLocal = text(formData, "expiresAt").trim();
  let expiresAt: string;
  if (expiresLocal === "") {
    try {
      expiresAt = defaultStaffExpiry(tournament.ends_on).toISOString();
    } catch {
      fail(tournament.id, "INVALID_EXPIRY");
    }
  } else {
    const iso = parisLocalToIso(expiresLocal);
    if (!iso) fail(tournament.id, "INVALID_EXPIRY");
    expiresAt = iso;
  }

  const token = generateStaffToken();
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("create_staff_token", {
    p_tournament_id: tournament.id,
    p_token_hash: await hashStaffToken(token),
    p_label: label,
    p_role: role.data,
    p_workshop_ids: workshopIds,
    p_expires_at: expiresAt,
  });
  if (error || typeof data !== "string") fail(tournament.id, error ? errorCode(error) : "inconnue");

  const store = await cookies();
  store.set(REVEAL_COOKIE, `${data}.${token}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: staffPath(tournament.id),
    maxAge: REVEAL_TTL_SECONDS,
  });
  revalidatePath(staffPath(tournament.id));
  redirect(staffPath(tournament.id));
}

export async function revokeStaffAccess(formData: FormData) {
  const id = text(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const tokenId = uuid.safeParse(text(formData, "tokenId"));
  if (!tokenId.success) fail(tournament.id, "FORBIDDEN");

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("revoke_staff_token", { p_token_id: tokenId.data });
  if (error) fail(tournament.id, errorCode(error));
  revalidatePath(staffPath(tournament.id));
  redirect(`${staffPath(tournament.id)}?ok=1`);
}

/** Supprime le cookie d'affichage unique (appelée par l'écran une fois le jeton affiché). */
export async function clearRevealedToken(tournamentId: string) {
  await requireTournamentManager(tournamentId);
  (await cookies()).delete({ name: REVEAL_COOKIE, path: staffPath(tournamentId) });
}

"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { generateStaffToken, hashStaffToken } from "@/domain/staff/token";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { appBaseUrl } from "@/lib/app-url";
import { qrSvg } from "@/lib/qr";
import { decryptStaffToken, encryptStaffToken, isValidStaffTokenKey } from "@/lib/staff/token-crypto";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { parisLocalToIso } from "@/lib/tournaments/paris-time";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import {
  defaultStaffExpiry,
  REVEAL_COOKIE,
  REVEAL_TTL_SECONDS,
  STAFF_LINK_KEY_MISSING,
  STAFF_ROLES,
  staffAccessUrl,
} from "@/lib/tournaments/staff";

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
 * Crée un accès : l'empreinte part en base, avec le jeton chiffré (AES-GCM, lié à l'identifiant
 * de l'accès, généré ici) si STAFF_TOKEN_KEY est valide ; sinon sans chiffré (lien non réaffichable).
 * Le jeton en clair est déposé dans un cookie httpOnly de très courte durée (jamais dans l'URL ni
 * dans un journal), lu une fois par la page.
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
  const tokenId = globalThis.crypto.randomUUID();
  const key = process.env.STAFF_TOKEN_KEY;
  const ciphertext = isValidStaffTokenKey(key) ? await encryptStaffToken(token, key, tokenId) : null;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("create_staff_token", {
    p_tournament_id: tournament.id,
    p_token_hash: await hashStaffToken(token),
    p_label: label,
    p_role: role.data,
    p_workshop_ids: workshopIds,
    p_expires_at: expiresAt,
    p_token_id: tokenId,
    p_token_ciphertext: ciphertext,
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

export type RevealedLink = { link: string; svg: string } | { error: string };

/**
 * Réaffiche le lien d'un accès actif (chargé du tournoi uniquement) : le chiffré est relu par la
 * RPC staff_token_ciphertext (qui vérifie les droits et journalise), déchiffré ici, jamais stocké ni
 * journalisé. Réponse d'action serveur : Cache-Control no-store (posé par Next.js).
 */
export async function revealStaffLink(tournamentId: string, tokenId: string): Promise<RevealedLink> {
  await requireTournamentManager(tournamentId);
  const id = uuid.safeParse(tokenId);
  if (!id.success) return { error: tournamentErrorMessage("FORBIDDEN") };
  const base = appBaseUrl(process.env);
  if (!base) return { error: tournamentErrorMessage("APP_URL_MISSING") };
  const key = process.env.STAFF_TOKEN_KEY;
  if (!isValidStaffTokenKey(key)) return { error: STAFF_LINK_KEY_MISSING };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("staff_token_ciphertext", { p_token_id: id.data });
  if (error) return { error: tournamentErrorMessage(errorCode(error)) };
  if (typeof data !== "string") {
    return { error: "Réaffichage indisponible : accès révoqué, expiré ou créé sans clé de chiffrement." };
  }
  let token: string;
  try {
    token = await decryptStaffToken(data, key, id.data);
  } catch {
    return { error: "Réaffichage impossible : la clé de chiffrement a changé depuis la création de l'accès." };
  }
  const link = staffAccessUrl(base, token);
  return { link, svg: await qrSvg(link) };
}

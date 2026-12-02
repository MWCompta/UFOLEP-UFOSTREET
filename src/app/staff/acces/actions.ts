"use server";

import { redirect, RedirectType } from "next/navigation";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { parseStaffHash } from "@/lib/tournaments/staff";

export type RedeemState = { error: string | null };

/**
 * Échange le jeton (reçu dans le corps du POST, jamais dans l'URL) contre un accès :
 * session anonyme (créée au besoin) puis redeem_staff_token. Le jeton n'est pas journalisé.
 */
export async function redeemStaffToken(_previous: RedeemState, formData: FormData): Promise<RedeemState> {
  const displayName = String(formData.get("displayName") ?? "").trim();
  if (displayName === "" || displayName.length > 40) return { error: tournamentErrorMessage("INVALID_DISPLAY_NAME") };
  const token = parseStaffHash(String(formData.get("token") ?? ""));
  if (!token) return { error: tournamentErrorMessage("INVALID_TOKEN") };

  const supabase = await createServerSupabase();
  const { data: current } = await supabase.auth.getUser();
  if (current.user && !current.user.is_anonymous) {
    return { error: "Déconnectez-vous d'abord pour utiliser un accès staff." };
  }
  if (!current.user) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) return { error: tournamentErrorMessage("ANONYMOUS_SESSION_REQUIRED") };
  }

  const { error } = await supabase.rpc("redeem_staff_token", { p_token: token, p_display_name: displayName });
  if (error) return { error: tournamentErrorMessage(rpcErrorCode(error)) };
  redirect("/staff", RedirectType.replace);
}

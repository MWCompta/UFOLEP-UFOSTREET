"use server";

import { redirect } from "next/navigation";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { createServerSupabase } from "@/lib/supabase/server";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export type RedeemState = { error: string | null };

/**
 * Échange le jeton contre un accès : session anonyme (créée au besoin) puis redeem_staff_token.
 * Le jeton n'est ni journalisé ni stocké ; en cas de succès on quitte l'URL qui le contient.
 */
export async function redeemStaffToken(token: string, _previous: RedeemState, formData: FormData): Promise<RedeemState> {
  const displayName = String(formData.get("displayName") ?? "").trim();
  if (displayName === "" || displayName.length > 40) return { error: tournamentErrorMessage("INVALID_DISPLAY_NAME") };
  if (typeof token !== "string" || token.length === 0 || token.length > 200) {
    return { error: tournamentErrorMessage("INVALID_TOKEN") };
  }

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
  redirect("/staff");
}

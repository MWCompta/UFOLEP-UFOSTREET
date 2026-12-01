import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/auth/safe-next";
import { getSessionUser } from "@/lib/auth/session";
import { homePathFor } from "@/lib/auth/session-model";
import { createServerSupabase } from "@/lib/supabase/server";

const TYPES: readonly EmailOtpType[] = ["signup", "magiclink", "recovery", "email_change"];

/** Confirmation par jeton (token_hash) : fonctionne même si le lien est ouvert sur un autre appareil. */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const tokenHash = searchParams.get("token_hash");
  const type = TYPES.find((t) => t === searchParams.get("type"));
  if (!tokenHash || !type) return NextResponse.redirect(`${origin}/connexion?erreur=lien`);

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
  if (error) return NextResponse.redirect(`${origin}/connexion?erreur=lien`);

  let target = safeNext(searchParams.get("next"));
  if (!target) {
    const user = await getSessionUser();
    target = user ? homePathFor(user) : "/espace";
  }
  return NextResponse.redirect(`${origin}${target}`);
}

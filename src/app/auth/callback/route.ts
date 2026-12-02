import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { homePathFor } from "@/lib/auth/session-model";
import { safeNext } from "@/lib/auth/safe-next";
import { createServerSupabase } from "@/lib/supabase/server";


export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  if (!code) return NextResponse.redirect(`${origin}/connexion?erreur=callback`);

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(`${origin}/connexion?erreur=callback`);

  let target = safeNext(searchParams.get("next"));
  if (!target) {
    const user = await getSessionUser();
    target = user ? homePathFor(user) : "/espace";
  }
  return NextResponse.redirect(`${origin}${target}`);
}

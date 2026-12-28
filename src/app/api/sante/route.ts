import { createClient } from "@supabase/supabase-js";

// Page « le site va bien » lue par la surveillance (.github/workflows/monitor.yml) :
// 200 {"ok":true} si la base répond à une lecture, 503 {"ok":false} sinon, sans aucun détail.
// La lecture régulière de la base évite aussi la mise en pause du projet Supabase gratuit.

export const dynamic = "force-dynamic";

const TIMEOUT_MS = 5000;

async function databaseAnswers(): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return false;
  try {
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    // Un seul essai, borné : une base qui ne répond pas donne 503 en quelques secondes.
    const { error } = await supabase
      .from("platform_settings")
      .select("public_refresh_seconds")
      .limit(1)
      .retry(false)
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    return !error;
  } catch {
    return false;
  }
}

export async function GET(): Promise<Response> {
  const ok = await databaseAnswers();
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}

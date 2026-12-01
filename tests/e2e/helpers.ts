import type { Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";

export async function login(page: Page, email: string) {
  await page.goto("/connexion");
  await page.getByLabel("Adresse e-mail").first().fill(email);
  await page.getByLabel("Mot de passe").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/(espace|admin)/);
}

/** Remet le demandeur à zéro : ni demande d'accès, ni rôle d'organisateur. */
export async function resetRequester(email: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile, error } = await db.from("profiles").select("id").eq("email", email).single();
  if (error) throw error;
  const r1 = await db.from("access_requests").delete().eq("user_id", profile.id);
  if (r1.error) throw r1.error;
  const r2 = await db
    .from("role_assignments")
    .delete()
    .eq("user_id", profile.id)
    .eq("role", "tournament_manager");
  if (r2.error) throw r2.error;
}

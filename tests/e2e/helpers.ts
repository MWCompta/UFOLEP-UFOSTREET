import type { Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";

export function serviceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Connexion par le formulaire. Sauf `tours: true` (tutorial.spec.ts), pose d'abord le cookie
 * `ufostreet-visite=off` : aucun parcours du didacticiel ne se lance et ne masque la page.
 */
export async function login(page: Page, email: string, { tours = false }: { tours?: boolean } = {}) {
  if (!tours) {
    await page.context().addCookies([{ name: "ufostreet-visite", value: "off", url: "http://localhost:3000" }]);
  }
  await page.goto("/connexion");
  await page.getByLabel("Adresse e-mail").first().fill(email);
  await page.getByLabel("Mot de passe").fill(E2E_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/(espace|admin)/);
}

/** Remet le demandeur à zéro : ni demande d'accès, ni rôle d'organisateur. */
export async function resetRequester(email: string) {
  const db = serviceClient();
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

/**
 * Connexion directe à la base locale (`supabase start`, ou E2E_DB_URL). Garde-fou : refuse tout hôte
 * qui n'est pas local (`who` : appelant, cité dans l'erreur).
 */
export async function localDb(who: string) {
  const connectionString = process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const host = new URL(connectionString).hostname.replace(/^\[|\]$/g, "");
  if (host.includes("supabase.co") || !["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(`${who} refuse l'hôte « ${host} » : base locale uniquement.`);
  }
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

/**
 * Supprime les tournois de test (slug préfixé `e2e-`) ; les tables liées partent en cascade.
 * La base n'autorise la suppression que des brouillons et aucun retour au brouillon : on passe par
 * une connexion directe (base locale de `supabase start`, ou E2E_DB_URL) qui suspend le seul
 * garde-fou de suppression le temps d'une transaction.
 */
export async function deleteE2eTournaments() {
  const client = await localDb("deleteE2eTournaments");
  try {
    await client.query("begin");
    await client.query("alter table public.tournaments disable trigger tournaments_delete_guard");
    await client.query("delete from public.tournaments where slug like 'e2e-%'");
    await client.query("alter table public.tournaments enable trigger tournaments_delete_guard");
    await client.query("commit");
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

/** Force le slug d'un tournoi créé par l'interface (le slug généré n'est pas prévisible). */
export async function forceTournamentSlug(tournamentId: string, slug: string) {
  const db = serviceClient();
  const { error } = await db.from("tournaments").update({ slug }).eq("id", tournamentId);
  if (error) throw error;
}

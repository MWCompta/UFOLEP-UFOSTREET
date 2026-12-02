import { existsSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { grantArchitect } from "./lib/grant-architect";
import { E2E_PASSWORD } from "./lib/e2e-constants";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const PASSWORD = E2E_PASSWORD;

async function ensureUser(db: SupabaseClient, email: string, firstName: string, lastName: string) {
  const { data: existing, error } = await db.from("profiles").select("id").eq("email", email).maybeSingle();
  if (error) throw error;
  if (existing) {
    console.log(`${email} existe déjà.`);
    return;
  }
  const { error: cErr } = await db.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { first_name: firstName, last_name: lastName },
  });
  if (cErr) throw cErr;
  console.log(`${email} créé.`);
}

/** Chargé de tournoi confirmé du comité 54 (rôle tournament_manager), idempotent. */
async function ensureCommitteeManager(db: SupabaseClient, email: string, committeeCode: string) {
  const { data: profile, error: pErr } = await db.from("profiles").select("id").eq("email", email).single();
  if (pErr) throw pErr;
  const { data: committee, error: cErr } = await db.from("committees").select("id").eq("code", committeeCode).single();
  if (cErr) throw cErr;
  const { data: existing, error: eErr } = await db
    .from("role_assignments")
    .select("id")
    .eq("user_id", profile.id)
    .eq("role", "tournament_manager")
    .eq("committee_id", committee.id)
    .maybeSingle();
  if (eErr) throw eErr;
  if (existing) {
    console.log(`${email} est déjà chargé du comité ${committeeCode}.`);
    return;
  }
  const { error } = await db
    .from("role_assignments")
    .insert({ user_id: profile.id, role: "tournament_manager", committee_id: committee.id });
  if (error) throw error;
  console.log(`${email} chargé du comité ${committeeCode}.`);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis");
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  await ensureUser(db, "architecte@test.local", "Archi", "Tecte");
  await ensureUser(db, "demandeur@test.local", "Demandeur", "Test");
  await ensureUser(db, "charge54@test.local", "Charlotte", "Cinquante-Quatre");
  await ensureCommitteeManager(db, "charge54@test.local", "54");
  console.log(await grantArchitect(db, "architecte@test.local"));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

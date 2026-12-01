import { existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

async function main() {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) throw new Error("Usage : pnpm bootstrap:architect <email>");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis");
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: profile, error: pErr } = await db
    .from("profiles")
    .select("id")
    .ilike("email", email)
    .maybeSingle();
  if (pErr) throw pErr;
  if (!profile) throw new Error(`Aucun compte avec l'e-mail ${email} : l'utilisateur doit d'abord se connecter une fois.`);

  const { data: existing, error: eErr } = await db
    .from("role_assignments")
    .select("id")
    .eq("user_id", profile.id)
    .eq("role", "architect")
    .maybeSingle();
  if (eErr) throw eErr;
  if (existing) {
    console.log(`${email} est déjà architecte : rien à faire.`);
    return;
  }

  const { data: created, error: iErr } = await db
    .from("role_assignments")
    .insert({ user_id: profile.id, role: "architect" })
    .select("id")
    .single();
  if (iErr) throw iErr;

  const { error: aErr } = await db.from("audit_log").insert({
    actor_id: null,
    action: "role.granted",
    entity: "role_assignments",
    entity_id: created.id,
    details: { bootstrap: true },
  });
  if (aErr) throw aErr;
  console.log(`Rôle architect attribué à ${email}.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

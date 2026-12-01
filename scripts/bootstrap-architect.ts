import { existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { grantArchitect } from "./lib/grant-architect";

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
  console.log(await grantArchitect(db, email));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appBaseUrl } from "@/lib/app-url";
import { getMailer, type Mailer } from "@/lib/mail/mailer";
import { loginLinkEmail, signupConfirmationEmail } from "@/lib/mail/templates";
import { createAdminSupabase } from "@/lib/supabase/admin";

// E-mails de connexion et de confirmation envoyés par l'application : Supabase génère le jeton,
// le lien pointe vers /auth/confirm (utilisable depuis un autre appareil).

export type EmailLinkDeps = { admin: SupabaseClient; mailer: Mailer; origin: string };

function defaultDeps(): EmailLinkDeps {
  const origin = appBaseUrl(process.env);
  if (!origin) throw new Error("APP_URL est manquant");
  return { admin: createAdminSupabase(), mailer: getMailer(), origin };
}

function confirmUrl(origin: string, tokenHash: string, query: string): string {
  return `${origin}/auth/confirm?token_hash=${encodeURIComponent(tokenHash)}&${query}`;
}

/** N'envoie rien, sans erreur, si aucun compte ne porte cette adresse. */
export async function sendLoginLink(email: string, deps: EmailLinkDeps = defaultDeps()): Promise<void> {
  const { admin, mailer, origin } = deps;
  const address = email.trim().toLowerCase();

  // generateLink « magiclink » créerait le compte d'une adresse inconnue : on vérifie d'abord.
  const { data: profile, error: lookupError } = await admin
    .from("profiles")
    .select("id")
    .eq("email", address)
    .maybeSingle();
  if (lookupError) throw new Error(`Lecture du compte impossible : ${lookupError.message}`);
  if (!profile) return;

  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: address });
  if (error) {
    if (error.code === "user_not_found") return;
    throw new Error(`Lien de connexion impossible : ${error.code ?? error.message}`);
  }
  const url = confirmUrl(origin, data.properties.hashed_token, "type=magiclink");
  await mailer.send({ to: [address], ...loginLinkEmail({ url }) });
}

/** Crée le compte (non confirmé) et envoie le lien de confirmation. */
export async function sendSignupConfirmation(
  args: { email: string; password: string; firstName: string; lastName: string },
  deps: EmailLinkDeps = defaultDeps(),
): Promise<"sent" | "exists"> {
  const { admin, mailer, origin } = deps;
  const address = args.email.trim().toLowerCase();
  const { data, error } = await admin.auth.admin.generateLink({
    type: "signup",
    email: address,
    password: args.password,
    options: { data: { first_name: args.firstName, last_name: args.lastName } },
  });
  if (error) {
    if (error.code === "email_exists" || error.code === "user_already_exists") return "exists";
    throw new Error(`Création du compte impossible : ${error.code ?? error.message}`);
  }
  const url = confirmUrl(origin, data.properties.hashed_token, "type=signup&next=/demande-acces");
  await mailer.send({ to: [address], ...signupConfirmationEmail({ url }) });
  return "sent";
}

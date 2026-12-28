import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appBaseUrl } from "@/lib/app-url";
import { getMailer, type Mailer } from "@/lib/mail/mailer";
import { accountExistsEmail, loginLinkEmail, signupConfirmationEmail, type EmailContent } from "@/lib/mail/templates";
import { saltedHash } from "@/lib/registration/client-ip";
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

/**
 * Limite d'envoi (par adresse et par provenance, cf. check_auth_mail_rate). Au-delà, les
 * fonctions ci-dessous se terminent comme après un envoi, sans rien faire.
 */
async function withinRate(admin: SupabaseClient, address: string, ipHash: string): Promise<boolean> {
  const emailHash = await saltedHash(`email:${address}`, process.env.RATE_LIMIT_SALT);
  const { data, error } = await admin.rpc("check_auth_mail_rate", { p_email_hash: emailHash, p_ip_hash: ipHash });
  if (error) throw new Error(`Limite d'envoi indisponible : ${error.message}`);
  return data === true;
}

/** Envoie un lien de connexion à un compte dont l'existence est établie. */
async function mailLoginLink(
  { admin, mailer, origin }: EmailLinkDeps,
  address: string,
  template: (p: { url: string }) => EmailContent,
): Promise<void> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: address });
  if (error) {
    if (error.code === "user_not_found") return;
    throw new Error(`Lien de connexion impossible : ${error.code ?? error.message}`);
  }
  const url = confirmUrl(origin, data.properties.hashed_token, "type=magiclink");
  await mailer.send({ to: [address], ...template({ url }) });
}

/** N'envoie rien, sans erreur, si aucun compte ne porte cette adresse. */
export async function sendLoginLink(email: string, ipHash: string, deps: EmailLinkDeps = defaultDeps()): Promise<void> {
  const { admin } = deps;
  const address = email.trim().toLowerCase();
  if (!(await withinRate(admin, address, ipHash))) return;

  // generateLink « magiclink » créerait le compte d'une adresse inconnue : on vérifie d'abord.
  const { data: profile, error: lookupError } = await admin
    .from("profiles")
    .select("id")
    .eq("email", address)
    .maybeSingle();
  if (lookupError) throw new Error(`Lecture du compte impossible : ${lookupError.message}`);
  if (!profile) return;
  await mailLoginLink(deps, address, loginLinkEmail);
}

/**
 * Crée le compte (non confirmé) et envoie le lien de confirmation. Adresse déjà inscrite :
 * le compte reste inchangé et reçoit un lien de connexion.
 */
export async function sendSignupConfirmation(
  args: { email: string; password: string; firstName: string; lastName: string; ipHash: string },
  deps: EmailLinkDeps = defaultDeps(),
): Promise<void> {
  const { admin, mailer, origin } = deps;
  const address = args.email.trim().toLowerCase();
  if (!(await withinRate(admin, address, args.ipHash))) return;

  const { data, error } = await admin.auth.admin.generateLink({
    type: "signup",
    email: address,
    password: args.password,
    options: { data: { first_name: args.firstName, last_name: args.lastName } },
  });
  if (error) {
    if (error.code === "email_exists" || error.code === "user_already_exists") {
      return mailLoginLink(deps, address, accountExistsEmail);
    }
    throw new Error(`Création du compte impossible : ${error.code ?? error.message}`);
  }
  const url = confirmUrl(origin, data.properties.hashed_token, "type=signup&next=/demande-acces");
  await mailer.send({ to: [address], ...signupConfirmationEmail({ url }) });
}

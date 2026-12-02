import type { SupabaseClient } from "@supabase/supabase-js";

/** Attribue le rôle architect (avec ligne d'audit) ; idempotent. Retourne un message lisible. */
export async function grantArchitect(db: SupabaseClient, email: string): Promise<string> {
  const { data: profiles, error: pErr } = await db
    .from("profiles")
    .select("id")
    .eq("email", email)
    .limit(2);
  if (pErr) throw pErr;
  if (!profiles || profiles.length === 0) {
    throw new Error(`Aucun compte avec l'e-mail ${email} : l'utilisateur doit d'abord se connecter une fois.`);
  }
  if (profiles.length > 1) throw new Error(`Plusieurs comptes correspondent à ${email} : abandon.`);
  const userId = profiles[0].id;

  const { data: authData, error: uErr } = await db.auth.admin.getUserById(userId);
  if (uErr) throw uErr;
  const authUser = authData.user;
  if (!authUser || authUser.is_anonymous) {
    throw new Error(`${email} est un compte anonyme : impossible d'en faire un architecte.`);
  }
  if (!authUser.email_confirmed_at) {
    throw new Error(`L'e-mail ${email} n'est pas confirmé : l'utilisateur doit d'abord confirmer son adresse.`);
  }

  const { data: existing, error: eErr } = await db
    .from("role_assignments")
    .select("id")
    .eq("user_id", userId)
    .eq("role", "architect")
    .maybeSingle();
  if (eErr) throw eErr;

  let assignmentId: string;
  let fresh = false;
  if (existing) {
    assignmentId = existing.id;
  } else {
    const { data: created, error: iErr } = await db
      .from("role_assignments")
      .insert({ user_id: userId, role: "architect" })
      .select("id")
      .single();
    if (iErr) throw iErr;
    assignmentId = created.id;
    fresh = true;
  }

  const { data: audit, error: sErr } = await db
    .from("audit_log")
    .select("id")
    .eq("action", "role.granted")
    .eq("entity", "role_assignment")
    .eq("entity_id", assignmentId)
    .limit(1);
  if (sErr) {
    if (fresh) await db.from("role_assignments").delete().eq("id", assignmentId);
    throw sErr;
  }

  if (!audit || audit.length === 0) {
    const { error: aErr } = await db.from("audit_log").insert({
      actor_id: null,
      action: "role.granted",
      entity: "role_assignment",
      entity_id: assignmentId,
      details: { bootstrap: true, user_id: userId, role: "architect" },
    });
    if (aErr) {
      if (fresh) await db.from("role_assignments").delete().eq("id", assignmentId);
      throw aErr;
    }
    return (
      fresh
        ? `Rôle architect attribué à ${email}.`
        : `${email} était déjà architecte ; ligne d'audit manquante ajoutée.`
    );
  }
  return `${email} est déjà architecte : rien à faire.`;
}

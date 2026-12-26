import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { Flash } from "@/components/ui/Flash";
import { cleanSearch } from "@/lib/admin/search";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { grantRole, revokeRole } from "./actions";
import { SectionTitle } from "@/components/ui/SectionTitle";

type Assignment = {
  id: string;
  user_id: string;
  role: string;
  committee_id: string | null;
  committees: { code: string; name: string } | null;
};

const ROLES: Record<string, string> = {
  architect: "Architecte",
  committee_manager: "Responsable de comité",
  tournament_manager: "Chargé·e de tournoi",
  staff: "Animateur·rice",
};

export default async function UtilisateursPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; erreur?: string; ok?: string }>;
}) {
  await requireArchitect();
  const { q = "", erreur, ok } = await searchParams;
  const search = cleanSearch(q);
  const supabase = await createServerSupabase();

  let profilesQuery = supabase
    .from("profiles")
    .select("id, email, first_name, last_name")
    .eq("is_anonymous", false)
    .order("last_name", { ascending: true })
    .limit(50);
  if (search) {
    const term = `%${search}%`;
    profilesQuery = profilesQuery.or(`email.ilike.${term},first_name.ilike.${term},last_name.ilike.${term}`);
  }
  const [{ data: profiles }, { data: committees }] = await Promise.all([
    profilesQuery,
    supabase.from("committees").select("id, code, name").eq("is_active", true).order("code"),
  ]);
  const ids = (profiles ?? []).map((p) => p.id);
  const { data: assignments } = ids.length
    ? await supabase
        .from("role_assignments")
        .select("id, user_id, role, committee_id, committees(code, name)")
        .in("user_id", ids)
        .neq("role", "staff")
    : { data: [] };
  const byUser = new Map<string, Assignment[]>();
  for (const a of (assignments ?? []) as unknown as Assignment[]) {
    byUser.set(a.user_id, [...(byUser.get(a.user_id) ?? []), a]);
  }
  const sortedCommittees = [...(committees ?? [])].sort((a, b) => a.code.localeCompare(b.code, "fr", { numeric: true }));

  return (
    <>
      <SectionTitle as="h1">Utilisateurs</SectionTitle>
      <Flash erreur={erreur} ok={ok} />
      <form className="panel flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field label="Rechercher par nom ou e-mail">
            <TextInput name="q" defaultValue={search} maxLength={80} />
          </Field>
        </div>
        <Button>Rechercher</Button>
      </form>
      {(profiles ?? []).length === 0 && <p className="panel p-4 text-sm">Aucun utilisateur trouvé.</p>}
      <ul className="flex flex-col gap-4">
        {(profiles ?? []).map((p) => {
          const roles = byUser.get(p.id) ?? [];
          const name = [p.first_name, p.last_name].filter(Boolean).join(" ") || "—";
          return (
            <li key={p.id} className="panel flex min-w-0 flex-col gap-3 p-4">
              <p className="break-words">
                <span className="font-heading text-2xl leading-none tracking-wide">{name}</span>{" "}
                <span className="text-sm text-muted">({p.email ?? "—"})</span>
              </p>
              {roles.length === 0 ? (
                <p className="text-sm text-muted">Aucun rôle.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {roles.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 text-sm">
                      <span className="border-2 border-primary bg-secondary px-2 pt-1 pb-0.5 font-heading text-base leading-none tracking-wide text-on-secondary">
                        {ROLES[r.role] ?? r.role}
                        {r.committees ? ` – ${r.committees.code} ${r.committees.name}` : ""}
                      </span>
                      <details>
                        <summary className="flex min-h-11 cursor-pointer items-center font-heading text-xl leading-none tracking-wide underline decoration-secondary decoration-4 underline-offset-4">Retirer</summary>
                        <form action={revokeRole} className="mt-2 flex flex-wrap items-center gap-3">
                          <input type="hidden" name="assignmentId" value={r.id} />
                          <span>Confirmer le retrait de ce rôle ?</span>
                          <Button variant="danger">Confirmer</Button>
                        </form>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center font-heading text-xl leading-none tracking-wide underline decoration-secondary decoration-4 underline-offset-4 self-start">Attribuer un rôle</summary>
                <form action={grantRole} className="mt-3 flex flex-col gap-3 border-t-2 border-primary/15 pt-3 sm:flex-row sm:items-end">
                  <input type="hidden" name="userId" value={p.id} />
                  <Field label="Rôle">
                    <Select name="role" defaultValue="tournament_manager">
                      <option value="tournament_manager">Chargé·e de tournoi</option>
                      <option value="architect">Architecte</option>
                    </Select>
                  </Field>
                  <Field label="Comité" hint="Obligatoire pour chargé·e de tournoi ; ignoré pour architecte.">
                    <Select name="committeeId" defaultValue="">
                      <option value="">—</option>
                      {sortedCommittees.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code} – {c.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button>Attribuer</Button>
                </form>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}

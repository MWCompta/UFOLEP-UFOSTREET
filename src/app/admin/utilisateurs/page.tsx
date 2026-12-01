import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { Flash } from "@/components/ui/Flash";
import { createServerSupabase } from "@/lib/supabase/server";
import { grantRole, revokeRole } from "./actions";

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

/** Retire les caractères qui ont un sens dans un filtre PostgREST ou un motif LIKE. */
function cleanSearch(q: string): string {
  return q.replace(/[,()%_*\\"'.:]/g, " ").trim().slice(0, 80);
}

export default async function UtilisateursPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; erreur?: string; ok?: string }>;
}) {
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
      <h1 className="font-heading text-3xl">Utilisateurs</h1>
      <Flash erreur={erreur} ok={ok} />
      <form className="flex items-end gap-2">
        <div className="flex-1">
          <Field label="Rechercher par nom ou e-mail">
            <TextInput name="q" defaultValue={search} maxLength={80} />
          </Field>
        </div>
        <Button>Rechercher</Button>
      </form>
      {(profiles ?? []).length === 0 && <p className="text-muted">Aucun utilisateur trouvé.</p>}
      <ul className="flex flex-col gap-4">
        {(profiles ?? []).map((p) => {
          const roles = byUser.get(p.id) ?? [];
          const name = [p.first_name, p.last_name].filter(Boolean).join(" ") || "—";
          return (
            <li key={p.id} className="flex flex-col gap-3 rounded border border-muted bg-surface p-4">
              <p className="font-semibold">
                {name} <span className="font-normal text-muted">({p.email ?? "—"})</span>
              </p>
              {roles.length === 0 ? (
                <p className="text-sm text-muted">Aucun rôle.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {roles.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-3 text-sm">
                      <span>
                        {ROLES[r.role] ?? r.role}
                        {r.committees ? ` – ${r.committees.code} ${r.committees.name}` : ""}
                      </span>
                      <details>
                        <summary className="cursor-pointer text-primary underline">Retirer</summary>
                        <form action={revokeRole} className="mt-2 flex items-center gap-2">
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
                <summary className="cursor-pointer text-sm text-primary underline">Attribuer un rôle</summary>
                <form action={grantRole} className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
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

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { Flash } from "@/components/ui/Flash";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { approveRequest, rejectRequest } from "./actions";

type Row = {
  id: string;
  function_title: string;
  message: string | null;
  status: string;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  profiles: { email: string | null; first_name: string | null; last_name: string | null } | null;
  committees: { code: string; name: string } | null;
};

const STATUTS: Record<string, string> = { approved: "Acceptée", rejected: "Refusée", pending: "En attente" };
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "—");

export default async function DemandesPage({
  searchParams,
}: {
  searchParams: Promise<{ onglet?: string; erreur?: string; ok?: string }>;
}) {
  await requireArchitect();
  const { onglet, erreur, ok } = await searchParams;
  const treated = onglet === "traitees";
  const supabase = await createServerSupabase();
  let query = supabase
    .from("access_requests")
    .select(
      "id, function_title, message, status, decided_at, decision_note, created_at, profiles!access_requests_user_id_fkey(email, first_name, last_name), committees(code, name)",
    );
  query = treated
    ? query.neq("status", "pending").order("decided_at", { ascending: false })
    : query.eq("status", "pending").order("created_at", { ascending: true });
  const { data } = await query.limit(100);
  const rows = (data ?? []) as unknown as Row[];

  const tab = (active: boolean) =>
    `rounded px-3 py-2 text-sm font-semibold ${active ? "bg-primary text-on-primary" : "border border-primary text-primary"}`;

  return (
    <>
      <h1 className="font-heading text-3xl">Demandes d&apos;accès</h1>
      <Flash erreur={erreur} ok={ok} />
      <div className="flex gap-2">
        <Link href="/admin/demandes" className={tab(!treated)}>
          En attente
        </Link>
        <Link href="/admin/demandes?onglet=traitees" className={tab(treated)}>
          Traitées
        </Link>
      </div>
      {rows.length === 0 && <p className="text-muted">Aucune demande.</p>}
      <ul className="flex flex-col gap-4">
        {rows.map((r) => {
          const name = [r.profiles?.first_name, r.profiles?.last_name].filter(Boolean).join(" ") || "—";
          return (
            <li key={r.id} className="flex flex-col gap-2 rounded border border-muted bg-surface p-4">
              <p className="font-semibold">
                {name} <span className="font-normal text-muted">({r.profiles?.email ?? "—"})</span>
              </p>
              <p className="text-sm">
                Comité : {r.committees ? `${r.committees.code} – ${r.committees.name}` : "—"} · Fonction :{" "}
                {r.function_title} · Demande du {date(r.created_at)}
              </p>
              {r.message && <p className="text-sm">Message : {r.message}</p>}
              {treated ? (
                <p className="text-sm text-muted">
                  {STATUTS[r.status] ?? r.status} le {date(r.decided_at)}
                  {r.decision_note ? ` — Motif : ${r.decision_note}` : ""}
                </p>
              ) : (
                <form className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <input type="hidden" name="requestId" value={r.id} />
                  <div className="flex-1">
                    <Field label="Motif (facultatif)">
                      <TextInput name="note" maxLength={2000} />
                    </Field>
                  </div>
                  <Button formAction={approveRequest}>Valider</Button>
                  <Button formAction={rejectRequest} variant="secondary">
                    Refuser
                  </Button>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { Flash } from "@/components/ui/Flash";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { approveRequest, rejectRequest } from "./actions";
import { SectionTitle } from "@/components/ui/SectionTitle";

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
    `flex min-h-11 items-center border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      active ? "bg-primary text-secondary" : "bg-background text-text"
    }`;

  return (
    <>
      <SectionTitle as="h1">Demandes d&apos;accès</SectionTitle>
      <Flash erreur={erreur} ok={ok} />
      <nav aria-label="Filtrer les demandes" className="flex flex-wrap gap-2">
        <Link href="/admin/demandes" aria-current={!treated ? "page" : undefined} className={tab(!treated)}>
          En attente
        </Link>
        <Link
          href="/admin/demandes?onglet=traitees"
          aria-current={treated ? "page" : undefined}
          className={tab(treated)}
        >
          Traitées
        </Link>
      </nav>
      {rows.length === 0 && <p className="panel p-4 text-sm">Aucune demande.</p>}
      <ul className="flex flex-col gap-4">
        {rows.map((r) => {
          const name = [r.profiles?.first_name, r.profiles?.last_name].filter(Boolean).join(" ") || "—";
          return (
            <li key={r.id} className="panel flex min-w-0 flex-col gap-2 p-4">
              <p className="break-words">
                <span className="font-heading text-2xl leading-none tracking-wide">{name}</span>{" "}
                <span className="text-sm text-muted">({r.profiles?.email ?? "—"})</span>
              </p>
              <p className="text-sm">
                Comité : {r.committees ? `${r.committees.code} – ${r.committees.name}` : "—"} · Fonction :{" "}
                {r.function_title} · Demande du {date(r.created_at)}
              </p>
              {r.message && <p className="border-l-4 border-secondary pl-3 text-sm break-words">Message : {r.message}</p>}
              {treated ? (
                <p className="text-sm font-semibold">
                  {STATUTS[r.status] ?? r.status} le {date(r.decided_at)}
                  {r.decision_note ? ` — Motif : ${r.decision_note}` : ""}
                </p>
              ) : (
                <form className="flex flex-col gap-3 border-t-2 border-primary/15 pt-3 sm:flex-row sm:items-end">
                  <input type="hidden" name="requestId" value={r.id} />
                  <div className="flex-1">
                    <Field label="Motif (facultatif)">
                      <TextInput name="note" maxLength={2000} />
                    </Field>
                  </div>
                  <Button formAction={approveRequest}>Valider</Button>
                  <Button formAction={rejectRequest} variant="danger">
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

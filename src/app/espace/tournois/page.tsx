import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Cell, Table } from "@/components/ui/Table";
import { STATUS_LABELS, type TournamentStatus } from "@/domain/tournament/status";
import { getSessionUser } from "@/lib/auth/session";
import { isArchitect } from "@/lib/auth/session-model";
import { managedCommitteeIds } from "@/lib/tournaments/access";
import { createServerSupabase } from "@/lib/supabase/server";
import { duplicateTournament } from "./actions";

type Row = {
  id: string;
  name: string;
  starts_on: string;
  ends_on: string;
  location: string;
  status: TournamentStatus;
  teams: { count: number }[] | null;
};

const dateFr = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC" });

function period(t: Row) {
  return t.starts_on === t.ends_on ? dateFr(t.starts_on) : `${dateFr(t.starts_on)} – ${dateFr(t.ends_on)}`;
}

async function ListContent({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  const architect = isArchitect(user);
  const committeeIds = managedCommitteeIds(user);
  if (!architect && committeeIds.length === 0) redirect("/espace");
  const { erreur, ok } = await searchParams;

  // La RLS laisse lire les tournois publiés : on restreint explicitement aux comités gérés.
  const supabase = await createServerSupabase();
  let query = supabase
    .from("tournaments")
    // Relation nommée : story_results relie aussi tournaments et teams (embarquement ambigu sinon).
    .select("id, name, starts_on, ends_on, location, status, teams!teams_tournament_id_fkey(count)")
    .order("starts_on", { ascending: false });
  if (!architect) query = query.in("committee_id", committeeIds);
  const { data, error } = await query;
  // Une erreur de lecture ne doit jamais s'afficher comme « Aucun tournoi ».
  if (error) throw new Error(`Lecture des tournois impossible : ${error.code ?? ""} ${error.message}`);
  const tournaments = (data ?? []) as unknown as Row[];

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-3xl">Mes tournois</h1>
        <Link href="/espace/tournois/nouveau" className="rounded bg-secondary px-3 py-2 text-sm font-semibold text-on-secondary">
          Créer un tournoi
        </Link>
      </header>
      <TournamentFlash erreur={erreur} ok={ok} />
      {tournaments.length === 0 ? (
        <p className="text-muted">Aucun tournoi pour le moment.</p>
      ) : (
        <Table headers={["Tournoi", "Dates", "Lieu", "Statut", "Équipes", ""]}>
          {tournaments.map((t) => (
            <tr key={t.id}>
              <Cell>
                <Link href={`/espace/tournois/${t.id}/infos`} className="font-semibold text-primary underline">
                  {t.name}
                </Link>
              </Cell>
              <Cell>{period(t)}</Cell>
              <Cell>{t.location || "—"}</Cell>
              <Cell>{STATUS_LABELS[t.status] ?? t.status}</Cell>
              <Cell>{t.teams?.[0]?.count ?? 0}</Cell>
              <Cell>
                <details>
                  <summary className="cursor-pointer text-primary underline">Dupliquer</summary>
                  <form action={duplicateTournament} className="mt-2 flex min-w-56 flex-col gap-2">
                    <input type="hidden" name="sourceId" value={t.id} />
                    <Field label="Nouveau nom">
                      <TextInput name="name" required minLength={3} maxLength={120} defaultValue={`${t.name} (copie)`} />
                    </Field>
                    <Field label="Début">
                      <TextInput type="date" name="startsOn" required />
                    </Field>
                    <Field label="Fin">
                      <TextInput type="date" name="endsOn" required />
                    </Field>
                    <Button className="self-start">Dupliquer</Button>
                  </form>
                </details>
              </Cell>
            </tr>
          ))}
        </Table>
      )}
      <Link href="/espace" className="text-sm text-primary underline">
        Retour à mon espace
      </Link>
    </>
  );
}

export default function TournoisPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-4xl flex-col gap-6 p-4 md:my-8 md:p-6">
      <Suspense fallback={<p>Chargement…</p>}>
        <ListContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextArea, TextInput } from "@/components/ui/Field";
import { NationalQualifierField } from "@/components/espace/NationalQualifierField";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { getSessionUser } from "@/lib/auth/session";
import { isArchitect } from "@/lib/auth/session-model";
import { managedCommitteeIds } from "@/lib/tournaments/access";
import { createServerSupabase } from "@/lib/supabase/server";
import { createTournament } from "../actions";
import { EVENT_TYPE_OPTIONS } from "../event-types";

async function NewContent({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  const architect = isArchitect(user);
  const committeeIds = managedCommitteeIds(user);
  if (!architect && committeeIds.length === 0) redirect("/espace");
  const { erreur } = await searchParams;

  const supabase = await createServerSupabase();
  let query = supabase.from("committees").select("id, code, name").eq("is_active", true);
  if (!architect) query = query.in("id", committeeIds);
  const { data } = await query;
  const committees = ((data ?? []) as { id: string; code: string; name: string }[]).sort((a, b) =>
    a.code.localeCompare(b.code, "fr", { numeric: true }),
  );

  return (
    <>
      <h1 className="font-heading text-3xl">Créer un tournoi</h1>
      <TournamentFlash erreur={erreur} />
      <form action={createTournament} className="flex flex-col gap-4">
        {committees.length === 1 ? (
          <input type="hidden" name="committeeId" value={committees[0].id} />
        ) : (
          <Field label="Comité">
            <Select name="committeeId" required defaultValue="">
              <option value="" disabled>
                Choisir un comité
              </option>
              {committees.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} – {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Nom du tournoi">
          <TextInput name="name" required minLength={3} maxLength={120} />
        </Field>
        <Field label="Type d'événement">
          <Select name="eventType" defaultValue="rdv">
            {EVENT_TYPE_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Début">
            <TextInput type="date" name="startsOn" required />
          </Field>
          <Field label="Fin">
            <TextInput type="date" name="endsOn" required />
          </Field>
        </div>
        <NationalQualifierField />
        <Field label="Lieu">
          <TextInput name="location" maxLength={200} />
        </Field>
        <Field label="Description" hint="Facultatif.">
          <TextArea name="description" rows={3} maxLength={2000} />
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <Button>Créer le tournoi</Button>
          <Link href="/espace/tournois" className="text-sm text-primary underline">
            Annuler
          </Link>
        </div>
      </form>
    </>
  );
}

export default function NouveauTournoiPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>;
}) {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-2xl flex-col gap-6 p-4 md:my-8 md:p-6">
      <Suspense fallback={<p>Chargement…</p>}>
        <NewContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

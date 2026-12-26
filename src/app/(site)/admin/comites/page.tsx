import { Button } from "@/components/ui/Button";
import { Field, TextInput, checkClass } from "@/components/ui/Field";
import { Flash } from "@/components/ui/Flash";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { createCommittee, updateCommittee } from "./actions";
import { SectionTitle } from "@/components/ui/SectionTitle";

type Committee = {
  id: string;
  code: string;
  name: string;
  department: string;
  region: string | null;
  is_active: boolean | null;
};

function CommitteeFields({ c }: { c?: Committee }) {
  return (
    <>
      <Field label="Code">
        <TextInput name="code" required maxLength={10} defaultValue={c?.code} readOnly={!!c} />
      </Field>
      <Field label="Nom">
        <TextInput name="name" required maxLength={200} defaultValue={c?.name} />
      </Field>
      <Field label="Département">
        <TextInput name="department" required maxLength={100} defaultValue={c?.department} />
      </Field>
      <Field label="Région">
        <TextInput name="region" maxLength={100} defaultValue={c?.region ?? ""} />
      </Field>
      <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
        <input type="checkbox" name="isActive" defaultChecked={c ? !!c.is_active : true} className={checkClass} />
        Actif
      </label>
    </>
  );
}

export default async function ComitesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; erreur?: string; ok?: string }>;
}) {
  await requireArchitect();
  const { q = "", erreur, ok } = await searchParams;
  const supabase = await createServerSupabase();
  const { data } = await supabase.from("committees").select("id, code, name, department, region, is_active");
  const needle = q.trim().toLocaleLowerCase("fr");
  const committees = ((data ?? []) as Committee[])
    .filter((c) => !needle || `${c.code} ${c.name} ${c.department} ${c.region ?? ""}`.toLocaleLowerCase("fr").includes(needle))
    .sort((a, b) => a.code.localeCompare(b.code, "fr", { numeric: true }));

  return (
    <>
      <SectionTitle as="h1">Comités</SectionTitle>
      <Flash erreur={erreur} ok={ok} />
      <form className="panel flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field label="Filtrer">
            <TextInput name="q" defaultValue={q} maxLength={80} />
          </Field>
        </div>
        <Button>Filtrer</Button>
      </form>

      <details className="panel p-4">
        <summary className="flex min-h-11 cursor-pointer items-center font-heading text-xl leading-none tracking-wide underline decoration-secondary decoration-4 underline-offset-4">Créer un comité</summary>
        <form action={createCommittee} className="mt-3 flex flex-col gap-3">
          <CommitteeFields />
          <Button className="self-start">Créer</Button>
        </form>
      </details>

      {committees.length === 0 && <p className="panel p-4 text-sm">Aucun comité.</p>}
      <ul className="flex flex-col gap-3">
        {committees.map((c) => (
          <li key={c.id} className="border-2 border-primary bg-background px-4 py-2">
            <details>
              <summary className="flex min-h-11 cursor-pointer flex-wrap items-baseline gap-x-2 pt-1">
                <span className="font-heading text-xl leading-tight tracking-wide">
                  {c.code} – {c.name}
                </span>{" "}
                <span className="text-sm text-muted">
                  {c.region ?? c.department} · {c.is_active ? "actif" : "inactif"}
                </span>
              </summary>
              <form action={updateCommittee} className="mt-2 mb-2 flex flex-col gap-3 border-t-2 border-primary/15 pt-3">
                <input type="hidden" name="id" value={c.id} />
                <CommitteeFields c={c} />
                <Button className="self-start">Enregistrer</Button>
              </form>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}

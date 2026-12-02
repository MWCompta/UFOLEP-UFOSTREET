import { RuleFields } from "@/components/admin/RuleFields";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextArea, TextInput } from "@/components/ui/Field";
import { Flash } from "@/components/ui/Flash";
import { UFOSTREET_DEFAULT_RULES, scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";
import { createActivity, setActivityArchived, updateActivity } from "./actions";

type Family = { id: string; label: string };
type Program = { id: string; name: string };
type Activity = {
  id: string;
  program_id: string;
  family_id: string;
  name: string;
  description: string | null;
  default_rule: unknown;
  default_duration_minutes: number;
  is_archived: boolean;
};

function ActivityFields({
  activity,
  families,
  programs,
}: {
  activity?: Activity;
  families: Family[];
  programs: Program[];
}) {
  const parsed = activity ? scoringRuleSchema.safeParse(activity.default_rule) : null;
  const rule: ScoringRule = parsed?.success ? parsed.data : UFOSTREET_DEFAULT_RULES.versus;
  return (
    <>
      {activity ? (
        <input type="hidden" name="programId" value={activity.program_id} />
      ) : (
        <Field label="Dispositif">
          <Select name="programId" required defaultValue={programs[0]?.id}>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Nom">
        <TextInput name="name" required maxLength={120} defaultValue={activity?.name} />
      </Field>
      <Field label="Famille">
        <Select name="familyId" required defaultValue={activity?.family_id ?? families[0]?.id}>
          {families.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Description (facultatif)">
        <TextArea name="description" rows={2} maxLength={1000} defaultValue={activity?.description ?? ""} />
      </Field>
      <Field label="Durée par défaut (minutes)" hint="Minimum réglementaire pour un défi : 8 minutes.">
        <TextInput
          name="durationMinutes"
          type="number"
          min={1}
          max={240}
          required
          defaultValue={activity?.default_duration_minutes ?? 10}
        />
      </Field>
      <RuleFields initial={rule} />
    </>
  );
}

export default async function CataloguePage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  await requireArchitect();
  const { erreur, ok } = await searchParams;
  const supabase = await createServerSupabase();
  const [{ data: families }, { data: programs }, { data: activities }] = await Promise.all([
    supabase.from("activity_families").select("id, label").order("sort_order"),
    supabase.from("programs").select("id, name").order("name"),
    supabase
      .from("activities")
      .select("id, program_id, family_id, name, description, default_rule, default_duration_minutes, is_archived")
      .is("committee_id", null)
      .order("name"),
  ]);
  const fams = (families ?? []) as Family[];
  const progs = (programs ?? []) as Program[];
  const all = (activities ?? []) as Activity[];

  return (
    <>
      <h1 className="font-heading text-3xl">Catalogue officiel</h1>
      <Flash erreur={erreur} ok={ok} />

      <details className="rounded border border-muted bg-surface p-4">
        <summary className="cursor-pointer font-semibold text-primary">Créer une activité</summary>
        <form action={createActivity} className="mt-3 flex flex-col gap-3">
          <ActivityFields families={fams} programs={progs} />
          <Button className="self-start">Créer</Button>
        </form>
      </details>

      {fams.map((f) => {
        const items = all.filter((a) => a.family_id === f.id);
        return (
          <section key={f.id} className="flex flex-col gap-2">
            <h2 className="font-heading text-xl">{f.label}</h2>
            {items.length === 0 && <p className="text-sm text-muted">Aucune activité.</p>}
            <ul className="flex flex-col gap-2">
              {items.map((a) => (
                <li key={a.id} className="rounded border border-muted p-3">
                  <details>
                    <summary className="cursor-pointer">
                      <span className="font-semibold">{a.name}</span>{" "}
                      <span className="text-sm text-muted">
                        {a.default_duration_minutes} min{a.is_archived ? " · archivée" : ""}
                      </span>
                    </summary>
                    <form action={updateActivity} className="mt-3 flex flex-col gap-3">
                      <input type="hidden" name="id" value={a.id} />
                      <ActivityFields activity={a} families={fams} programs={progs} />
                      <Button className="self-start">Enregistrer</Button>
                    </form>
                    <form action={setActivityArchived} className="mt-3">
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="archived" value={a.is_archived ? "false" : "true"} />
                      <Button variant="secondary">{a.is_archived ? "Désarchiver" : "Archiver"}</Button>
                    </form>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

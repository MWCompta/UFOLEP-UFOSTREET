import { PlayGroupsEditor } from "@/components/categories/PlayGroupsEditor";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { checkClass, Field, Select, TextInput } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { toPlayGroups } from "@/lib/schedule/load";
import { createServerSupabase } from "@/lib/supabase/server";
import { addCustomCategory, deleteCategory, savePlayGroups, syncTemplateCategories } from "./actions";

const GENDER_LABELS: Record<string, string> = {
  any: "Tous genres",
  mixed: "Possiblement mixte",
  female: "Féminin",
};

type Cat = {
  id: string;
  label: string;
  birth_year_min: number | null;
  birth_year_max: number | null;
  gender_rule: string;
};
type TournamentCat = Cat & { play_group_id: string };

function years(c: { birth_year_min: number | null; birth_year_max: number | null }) {
  if (c.birth_year_min === null && c.birth_year_max === null) return "toutes années de naissance";
  if (c.birth_year_min === c.birth_year_max) return `nés en ${c.birth_year_min}`;
  return `nés ${c.birth_year_min ?? "…"}–${c.birth_year_max ?? "…"}`;
}

export default async function CategoriesPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament } = await requireTournamentManager(id);
  const supabase = await createServerSupabase();
  const [{ data: templates }, { data: categories }, { data: playGroups }] = await Promise.all([
    supabase
      .from("category_templates")
      .select("id, label, birth_year_min, birth_year_max, gender_rule")
      .eq("season_id", tournament.season_id)
      .order("sort_order"),
    supabase
      .from("tournament_categories")
      .select("id, label, birth_year_min, birth_year_max, gender_rule, play_group_id")
      .eq("tournament_id", id)
      .order("sort_order")
      .order("id"),
    supabase.from("play_groups").select("id, finals_merged").eq("tournament_id", id),
  ]);
  const cats = (categories ?? []) as TournamentCat[];
  const groups = toPlayGroups(cats, (playGroups ?? []) as { id: string; finals_merged: boolean }[]);
  const isActive = (t: Cat) =>
    cats.some(
      (c) =>
        c.label === t.label &&
        c.birth_year_min === t.birth_year_min &&
        c.birth_year_max === t.birth_year_max &&
        c.gender_rule === t.gender_rule,
    );

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="flex flex-col gap-4">
          <SectionTitle>Catégories de la saison</SectionTitle>
          <form action={syncTemplateCategories} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={id} />
            {(templates ?? []).length === 0 && (
              <p className="text-sm text-muted">Aucun modèle de catégorie pour la saison de ce tournoi.</p>
            )}
            {((templates ?? []) as Cat[]).map((t) => (
              <label key={t.id} className="flex min-h-11 items-center gap-3 border-b-2 border-primary/10 text-sm">
                <input type="checkbox" name="templateId" value={t.id} defaultChecked={isActive(t)} className={checkClass} />
                <span>
                  <span className="font-semibold">{t.label}</span>{" "}
                  <span className="text-muted">({years(t)} · {GENDER_LABELS[t.gender_rule]})</span>
                </span>
              </label>
            ))}
            <Button className="mt-2 self-start">Enregistrer la sélection</Button>
          </form>
        </Card>

        {cats.length === 0 ? (
          <EmptyState
            title="Aucune catégorie pour l'instant"
            text="Cochez les catégories de la saison puis enregistrez la sélection, ou ajoutez une catégorie libre plus bas."
          />
        ) : (
          <Card className="flex flex-col gap-4">
            <SectionTitle>Catégories du tournoi</SectionTitle>
            <ul className="flex flex-col gap-3">
              {cats.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-2 border-l-8 border-primary border-l-secondary bg-background px-3 py-2"
                >
                  <span>
                    <span className="font-heading text-2xl leading-none tracking-wide">{c.label}</span>{" "}
                    <span className="text-sm text-muted">
                      {years(c)} · {GENDER_LABELS[c.gender_rule]}
                    </span>
                  </span>
                  <form action={deleteCategory}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="categoryId" value={c.id} />
                    <Button variant="danger">Supprimer</Button>
                  </form>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <Card>
        <PlayGroupsEditor
          tournamentId={id}
          categories={cats.map((c) => ({ id: c.id, label: c.label }))}
          groups={groups}
          savePlayGroups={savePlayGroups}
        />
      </Card>

      <details className="panel group p-5">
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-heading text-2xl leading-none tracking-wide">
          <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-45 motion-reduce:transition-none">
            +
          </span>
          Ajouter une catégorie libre
        </summary>
        <form action={addCustomCategory} className="mt-4 flex flex-col gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Libellé">
            <TextInput name="label" required maxLength={80} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Né·e à partir de (année, facultatif)">
              <TextInput name="birthYearMin" type="number" min={1900} max={2100} />
            </Field>
            <Field label="Né·e jusqu'à (année, facultatif)">
              <TextInput name="birthYearMax" type="number" min={1900} max={2100} />
            </Field>
          </div>
          <Field label="Règle de genre">
            <Select name="genderRule" defaultValue="any">
              {Object.entries(GENDER_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Button className="self-start">Ajouter</Button>
        </form>
      </details>
    </>
  );
}

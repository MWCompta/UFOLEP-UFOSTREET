import { FinalTemplatesFields } from "@/components/espace/FinalTemplatesFields";
import { FinalsFormatFields } from "@/components/espace/FinalsFormatFields";
import { TieBreakerOrder } from "@/components/espace/TieBreakerOrder";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { NOTICE } from "@/components/ui/Notice";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { Field, Select, TextInput, YesNo } from "@/components/ui/Field";
import { COACH_CARDS, COACH_CARDS_INTRO } from "@/domain/tournament/settings";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { saveFormat } from "./actions";

export default async function FormatPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);
  const f = t.finals;
  const s = t.settings;

  // Au moins une catégorie qualifiée : le format est figé jusqu'à l'annulation des qualifications.
  const supabase = await createServerSupabase();
  const [brackets, workshops, mergedGroups] = await Promise.all([
    supabase.from("final_brackets").select("category_id").eq("tournament_id", t.id).limit(1),
    supabase.from("workshops").select("id, label").eq("tournament_id", t.id).order("label"),
    // Groupe fusionné « Jusqu'à la fin » : il est une seule unité de qualification (rappel ci-dessous).
    supabase.from("play_groups").select("id").eq("tournament_id", t.id).eq("finals_merged", true).limit(1),
  ]);
  const frozen = (brackets.data?.length ?? 0) > 0;
  const finalsMerged = (mergedGroups.data?.length ?? 0) > 0;

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />
      {frozen && (
        <p role="status" className={NOTICE.info}>
          Le format est figé : au moins une catégorie est qualifiée pour la phase finale. Annulez d&apos;abord les
          qualifications depuis la table de marque pour le modifier.
        </p>
      )}
      <form action={saveFormat} className="flex flex-col gap-6">
        <input type="hidden" name="id" value={t.id} />
        <fieldset disabled={frozen} className="m-0 flex min-w-0 flex-col gap-6 border-0 p-0">
          <FinalsFormatFields initial={f} />
          {finalsMerged && (
            <p role="note" className={NOTICE.info}>
              Un groupe fusionné jusqu&apos;à la fin qualifie autant d&apos;équipes qu&apos;une catégorie seule, quelle
              que soit leur catégorie.
            </p>
          )}

          <FinalTemplatesFields
            initial={f.templates}
            workshops={(workshops.data ?? []).map((w) => ({ id: String(w.id), label: String(w.label) }))}
          />

          <section className="panel flex flex-col gap-4 p-5">
            <SectionTitle>Déroulement</SectionTitle>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre de ruptures">
                <TextInput type="number" name="ruptures" min={0} max={10} required defaultValue={s.ruptures} />
              </Field>
              <Field label="Durée par défaut des défis (minutes)">
                <TextInput
                  type="number"
                  name="defaultDurationMinutes"
                  min={1}
                  max={240}
                  required
                  defaultValue={s.defaultDurationMinutes}
                />
              </Field>
              <Field label="Points de forfait">
                <TextInput
                  type="number"
                  name="forfeitPoints"
                  min={0}
                  max={100}
                  required
                  defaultValue={s.forfeitPoints}
                />
              </Field>
              <Field label="Score d'un forfait (duel)">
                <TextInput type="number" name="forfeitScore" min={0} max={50} required defaultValue={s.forfeitScore} />
              </Field>
              <Field label="Qui saisit les résultats">
                <Select name="scoringBy" defaultValue={s.scoringBy}>
                  <option value="scorers">Animateur·rices et table de marque</option>
                  <option value="table">Table de marque seule</option>
                </Select>
              </Field>
              <YesNo name="storyChallenge" label="Défi 11 Story" value={s.storyChallenge} />
            </div>
            <YesNo name="coachCards" label="Cartes coachs" value={s.coachCards} />
            <div className="border-2 border-dashed border-primary bg-background p-4 text-sm">
              <p>{COACH_CARDS_INTRO}</p>
              <ul className="mt-2 list-disc pl-5">
                {COACH_CARDS.map((c) => (
                  <li key={c.name}>
                    <strong className="font-heading text-lg font-normal tracking-wide">{c.name}</strong> : {c.effect}
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <Card>
            <TieBreakerOrder initial={s.tieBreakers} />
          </Card>

          {!frozen && (
            <Button size="lg" className="self-start">
              Enregistrer
            </Button>
          )}
        </fieldset>
      </form>
    </>
  );
}

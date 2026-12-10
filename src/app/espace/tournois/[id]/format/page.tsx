import { FinalsFormatFields } from "@/components/espace/FinalsFormatFields";
import { TieBreakerOrder } from "@/components/espace/TieBreakerOrder";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput, YesNo } from "@/components/ui/Field";
import { COACH_CARDS, COACH_CARDS_INTRO } from "@/domain/tournament/settings";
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

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />
      <form action={saveFormat} className="flex flex-col gap-6">
        <input type="hidden" name="id" value={t.id} />

        <FinalsFormatFields initial={f} />

        <section className="flex flex-col gap-4">
          <h2 className="font-heading text-xl">Déroulement</h2>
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
              <TextInput type="number" name="forfeitPoints" min={0} max={100} required defaultValue={s.forfeitPoints} />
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
          <div className="rounded border border-muted bg-surface p-3 text-sm">
            <p>{COACH_CARDS_INTRO}</p>
            <ul className="mt-2 list-disc pl-5">
              {COACH_CARDS.map((c) => (
                <li key={c.name}>
                  <strong>{c.name}</strong> : {c.effect}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <TieBreakerOrder initial={s.tieBreakers} />

        <Button className="self-start">Enregistrer</Button>
      </form>
    </>
  );
}

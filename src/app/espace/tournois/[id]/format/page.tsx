import { TieBreakerOrder } from "@/components/espace/TieBreakerOrder";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { FINALS_FORMATS, FINALS_LABELS } from "@/domain/tournament/finals";
import { COACH_CARDS_TEXT } from "@/domain/tournament/settings";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { saveFormat } from "./actions";

function YesNo({ name, label, value, hint }: { name: string; label: string; value: boolean; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <Select name={name} defaultValue={value ? "oui" : "non"}>
        <option value="oui">Oui</option>
        <option value="non">Non</option>
      </Select>
    </Field>
  );
}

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

        <fieldset className="flex flex-col gap-2">
          <legend className="font-heading text-xl">Y aura-t-il une phase finale ?</legend>
          {FINALS_FORMATS.map((fmt) => (
            <label key={fmt} className="flex items-center gap-2 text-sm">
              <input type="radio" name="finalsFormat" value={fmt} defaultChecked={f.format === fmt} required />
              {FINALS_LABELS[fmt]}
            </label>
          ))}
        </fieldset>

        <section className="flex flex-col gap-4">
          <h2 className="font-heading text-xl">Réglages de la phase finale</h2>
          <p className="text-sm text-muted">Ces réglages s&apos;appliquent selon le format choisi.</p>
          <Field
            label="Nombre de qualifiés"
            hint="Seulement pour « Poule finale » et « Personnalisé » (2 à 64). Ignoré pour les autres formats."
          >
            <TextInput type="number" name="qualifiers" min={2} max={64} defaultValue={f.qualifiers ?? ""} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Appariements">
              <Select name="seeding" defaultValue={f.seeding}>
                <option value="ranking">Selon le classement</option>
                <option value="draw">Tirage au sort</option>
              </Select>
            </Field>
            <Field label="En cas d'égalité en phase finale">
              <Select name="tieBreak" defaultValue={f.tieBreak}>
                <option value="sudden_death">Mort subite</option>
                <option value="extra_time">Prolongation</option>
                <option value="preliminary_rank">Classement de la phase préliminaire</option>
              </Select>
            </Field>
            <YesNo name="thirdPlace" label="Petite finale (3e place)" value={f.thirdPlace} />
            <YesNo
              name="placementMatches"
              label="Matchs de classement (5e à 8e places)"
              value={f.placementMatches}
            />
          </div>
        </section>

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
            <YesNo name="storyChallenge" label="Défi 11 Story" value={s.storyChallenge} />
          </div>
          <YesNo name="coachCards" label="Cartes coachs" value={s.coachCards} />
          <p className="rounded border border-muted bg-surface p-3 text-sm">{COACH_CARDS_TEXT}</p>
        </section>

        <TieBreakerOrder initial={s.tieBreakers} />

        <Button className="self-start">Enregistrer</Button>
      </form>
    </>
  );
}

import { RuleFields } from "@/components/admin/RuleFields";
import { RUPTURE_FORMAT_LABELS } from "@/lib/schedule/labels";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { UFOSTREET_DEFAULT_RULES, scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { suggestedDistribution, type FamilyCounts } from "@/domain/tournament/distribution";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { createServerSupabase } from "@/lib/supabase/server";
import { addWorkshop, applyDurationToAll, createCustomActivity, deleteWorkshop, moveWorkshop, updateWorkshop } from "./actions";

type Family = { id: string; label: string };
type Activity = {
  id: string;
  family_id: string;
  name: string;
  committee_id: string | null;
  rupture_format: keyof typeof RUPTURE_FORMAT_LABELS;
};
type Workshop = {
  id: string;
  activity_id: string;
  label: string;
  location_label: string;
  educators: string;
  rule: unknown;
  duration_minutes: number;
  in_rotation: boolean;
};

const DISTRIBUTION_FAMILIES: (keyof FamilyCounts)[] = ["classic", "citizenship", "urban", "freestyle", "rupture"];

export default async function AteliersPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string; equipes?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok, equipes } = await searchParams;
  const { tournament } = await requireTournamentManager(id);
  const supabase = await createServerSupabase();
  const [{ data: families }, { data: activities }, { data: workshops }] = await Promise.all([
    supabase.from("activity_families").select("id, label").order("sort_order"),
    supabase
      .from("activities")
      .select("id, family_id, name, committee_id, rupture_format")
      .eq("program_id", tournament.program_id)
      .eq("is_archived", false)
      .or(`committee_id.is.null,committee_id.eq.${tournament.committee_id}`)
      .order("name"),
    supabase
      .from("workshops")
      .select("id, activity_id, label, location_label, educators, rule, duration_minutes, in_rotation")
      .eq("tournament_id", id)
      .order("sort_order")
      .order("id"),
  ]);
  const fams = (families ?? []) as Family[];
  const acts = (activities ?? []) as Activity[];
  const items = (workshops ?? []) as Workshop[];
  const familyOf = new Map(acts.map((a) => [a.id, a.family_id]));
  const activityOf = new Map(acts.map((a) => [a.id, a]));

  // Répartition indicative : équipes attendues = saisie, sinon plafond d'inscription.
  const typed = Number.parseInt(equipes ?? "", 10);
  const teamCount = Number.isFinite(typed) && typed > 0 ? typed : tournament.settings.registration.maxTeams;
  const suggested = teamCount !== null ? suggestedDistribution(teamCount) : null;
  const currentCount = (familyId: string) => items.filter((w) => familyOf.get(w.activity_id) === familyId).length;

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />

      <section aria-label="Répartition indicative du livret" className="rounded border border-muted bg-surface p-4">
        <h2 className="font-heading text-xl">Répartition indicative du livret</h2>
        <form method="get" className="mt-2 flex flex-wrap items-end gap-2">
          <Field label="Nombre d'équipes attendues">
            <TextInput name="equipes" type="number" min={1} max={500} defaultValue={teamCount ?? ""} />
          </Field>
          <Button variant="secondary">Afficher</Button>
        </form>
        {teamCount === null ? (
          <p className="mt-2 text-sm">Indiquez un nombre d&apos;équipes pour afficher un repère.</p>
        ) : suggested === null ? (
          <p className="mt-2 text-sm">Le livret ne donne pas de repère pour moins de 6 équipes.</p>
        ) : (
          <>
            <p className="mt-2 text-sm">Répartition indicative du livret pour {teamCount} équipes</p>
            <table className="mt-2 w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th className="py-1">Famille</th>
                  <th className="py-1">Indicatif</th>
                  <th className="py-1">Actuel</th>
                </tr>
              </thead>
              <tbody>
                {DISTRIBUTION_FAMILIES.map((fid) => (
                  <tr key={fid}>
                    <td className="py-1">{fams.find((f) => f.id === fid)?.label ?? fid}</td>
                    <td className="py-1">{suggested[fid]}</td>
                    <td className="py-1">{currentCount(fid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Ateliers du tournoi</h2>
        {items.length === 0 && <p className="text-sm text-muted">Aucun atelier pour le moment.</p>}
        {items.length > 0 && (
          <form action={applyDurationToAll} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={id} />
            <Field label="Appliquer à tous les ateliers : durée (min)">
              <TextInput
                name="durationMinutes"
                type="number"
                min={1}
                max={240}
                required
                defaultValue={tournament.settings.defaultDurationMinutes}
              />
            </Field>
            <Button variant="secondary">Appliquer à tous</Button>
          </form>
        )}
        <ol className="flex flex-col gap-2">
          {items.map((w, index) => {
            const parsed = scoringRuleSchema.safeParse(w.rule);
            const rule: ScoringRule = parsed.success ? parsed.data : UFOSTREET_DEFAULT_RULES.versus;
            const activity = activityOf.get(w.activity_id);
            const ruptureFormat = activity?.family_id === "rupture" ? RUPTURE_FORMAT_LABELS[activity.rupture_format] : null;
            return (
              <li key={w.id} className="rounded border border-muted p-3 odd:bg-surface">
                <details>
                  <summary className="cursor-pointer">
                    <span className="font-semibold">{w.label}</span>{" "}
                    <span className="text-sm text-muted">
                      {w.duration_minutes} min{w.location_label ? ` · ${w.location_label}` : ""} ·{" "}
                      {w.in_rotation ? "En rotation" : "Hors rotation"}
                      {ruptureFormat ? ` · Rupture, format par défaut : ${ruptureFormat}` : ""}
                    </span>
                  </summary>
                  <form action={updateWorkshop} className="mt-3 flex flex-col gap-3">
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="workshopId" value={w.id} />
                    <Field label="Libellé">
                      <TextInput name="label" required maxLength={80} defaultValue={w.label} />
                    </Field>
                    <Field label="Terrain">
                      <TextInput name="locationLabel" maxLength={120} defaultValue={w.location_label} />
                    </Field>
                    <Field label="Éducateur·rices" hint="Prénoms séparés par des virgules ; non publics.">
                      <TextInput name="educators" maxLength={300} defaultValue={w.educators} />
                    </Field>
                    <Field label="Durée (minutes)">
                      <TextInput
                        name="durationMinutes"
                        type="number"
                        min={1}
                        max={240}
                        required
                        defaultValue={w.duration_minutes}
                      />
                    </Field>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="inRotation" defaultChecked={w.in_rotation} />
                      <span>En rotation (l&apos;atelier accueille des rencontres à chaque tour)</span>
                    </label>
                    {ruptureFormat && (
                      <p className="text-xs text-muted">
                        Format de rupture par défaut : {ruptureFormat}. Il se change bloc par bloc dans l&apos;onglet Planning.
                      </p>
                    )}
                    <RuleFields initial={rule} />
                    <Button className="self-start">Enregistrer</Button>
                  </form>
                </details>
                <div className="mt-2 flex flex-wrap gap-2">
                  <form action={moveWorkshop}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="workshopId" value={w.id} />
                    <input type="hidden" name="direction" value="up" />
                    <Button variant="secondary" disabled={index === 0} aria-label={`Monter ${w.label}`}>
                      Monter
                    </Button>
                  </form>
                  <form action={moveWorkshop}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="workshopId" value={w.id} />
                    <input type="hidden" name="direction" value="down" />
                    <Button variant="secondary" disabled={index === items.length - 1} aria-label={`Descendre ${w.label}`}>
                      Descendre
                    </Button>
                  </form>
                  <form action={deleteWorkshop}>
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="workshopId" value={w.id} />
                    <Button variant="danger" aria-label={`Supprimer ${w.label}`}>
                      Supprimer
                    </Button>
                  </form>
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Catalogue d&apos;activités</h2>
        {fams.map((f) => {
          const list = acts.filter((a) => a.family_id === f.id);
          return (
            <div key={f.id} className="flex flex-col gap-1">
              <h3 className="font-semibold">{f.label}</h3>
              {list.length === 0 && <p className="text-sm text-muted">Aucune activité.</p>}
              <ul className="flex flex-col">
                {list.map((a) => (
                  <li
                    key={a.id}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-muted/60 px-2 py-1.5 text-sm odd:bg-surface hover:bg-primary/5"
                  >
                    <span>
                      {a.name}
                      {a.committee_id ? <span className="text-muted"> (personnalisée)</span> : null}
                    </span>
                    {/* Repère visuel : relie l'activité à son bouton « Ajouter ». */}
                    <span aria-hidden="true" className="min-w-8 flex-1 self-center border-b-2 border-dotted border-muted" />
                    <form action={addWorkshop}>
                      <input type="hidden" name="id" value={id} />
                      <input type="hidden" name="activityId" value={a.id} />
                      <Button variant="secondary">Ajouter {a.name}</Button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <details className="rounded border border-muted bg-surface p-4">
        <summary className="cursor-pointer font-semibold text-primary">Créer une activité personnalisée</summary>
        <form action={createCustomActivity} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="id" value={id} />
          <Field label="Nom">
            <TextInput name="name" required maxLength={80} />
          </Field>
          <Field label="Famille">
            <Select name="familyId" required defaultValue={fams[0]?.id}>
              {fams.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Durée (minutes)">
            <TextInput
              name="durationMinutes"
              type="number"
              min={1}
              max={240}
              required
              defaultValue={tournament.settings.defaultDurationMinutes}
            />
          </Field>
          <p className="text-xs text-muted">
            Le barème par défaut dépend de la famille ; vous pourrez l&apos;ajuster ensuite dans l&apos;atelier.
          </p>
          <Button className="self-start">Créer et ajouter</Button>
        </form>
      </details>
    </>
  );
}

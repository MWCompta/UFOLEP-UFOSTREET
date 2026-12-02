import { PublicLink } from "@/components/espace/PublicLink";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { isoToParisLocal } from "@/lib/tournaments/paris-time";
import { saveRegistration } from "./actions";

function YesNo({ name, label, value }: { name: string; label: string; value: boolean }) {
  return (
    <Field label={label}>
      <Select name={name} defaultValue={value ? "oui" : "non"}>
        <option value="oui">Oui</option>
        <option value="non">Non</option>
      </Select>
    </Field>
  );
}

export default async function InscriptionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);
  const r = t.settings.registration;

  const supabase = await createServerSupabase();
  const count = async (status: string) => {
    const { count: n } = await supabase
      .from("teams")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", id)
      .eq("status", status);
    return n ?? 0;
  };
  const [pending, confirmed, waitlisted] = await Promise.all([
    count("pending"),
    count("confirmed"),
    count("waitlisted"),
  ]);

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />

      <section aria-label="Compteurs" className="grid grid-cols-3 gap-2 text-center">
        {[
          ["En attente", pending],
          ["Confirmées", confirmed],
          ["Liste d'attente", waitlisted],
        ].map(([label, n]) => (
          <div key={label} className="rounded border border-muted bg-surface p-3">
            <p className="font-heading text-2xl">{n}</p>
            <p className="text-sm">{label}</p>
          </div>
        ))}
      </section>

      <PublicLink tournamentId={t.id} slug={t.slug} />

      <form action={saveRegistration} className="flex flex-col gap-4">
        <input type="hidden" name="id" value={t.id} />
        <h2 className="font-heading text-xl">Réglages des inscriptions</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <YesNo name="online" label="Inscriptions en ligne" value={r.online} />
          <Field label="Date de clôture (heure de Paris)" hint="Laisser vide pour ne pas fixer de date.">
            <TextInput type="datetime-local" name="closesAt" defaultValue={isoToParisLocal(r.closesAt)} />
          </Field>
          <Field label="Plafond d'équipes" hint="Laisser vide pour ne pas limiter.">
            <TextInput type="number" name="maxTeams" min={1} max={1000} defaultValue={r.maxTeams ?? ""} />
          </Field>
          <YesNo name="waitlist" label="Liste d'attente au-delà du plafond" value={r.waitlist} />
          <Field label="Joueur·ses par équipe (minimum)">
            <TextInput type="number" name="minPlayers" min={1} max={30} required defaultValue={r.minPlayers} />
          </Field>
          <Field label="Joueur·ses par équipe (maximum)">
            <TextInput type="number" name="maxPlayers" min={1} max={30} required defaultValue={r.maxPlayers} />
          </Field>
        </div>
        <h3 className="font-heading text-lg">Exigences à l&apos;inscription</h3>
        <div className="grid gap-4 sm:grid-cols-3">
          <YesNo name="requireImageConsent" label="Droit à l'image" value={r.requireImageConsent} />
          <YesNo name="requireAffiliation" label="Affiliation / structure" value={r.requireAffiliation} />
          <YesNo name="requireReferentPhone" label="Téléphone du référent" value={r.requireReferentPhone} />
        </div>
        <Button className="self-start">Enregistrer</Button>
      </form>
    </>
  );
}

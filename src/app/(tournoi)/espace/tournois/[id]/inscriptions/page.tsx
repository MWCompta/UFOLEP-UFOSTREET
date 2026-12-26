import Link from "next/link";
import { PublicLink } from "@/components/espace/PublicLink";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Field, TextInput, YesNo } from "@/components/ui/Field";
import { PlayerLoyaltyBadges } from "@/components/loyalty/LoyaltyBadge";
import { readPlayerBadges } from "@/lib/loyalty/badges";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { isoToParisLocal } from "@/lib/tournaments/paris-time";
import { saveRegistration } from "./actions";

type PendingTeam = {
  id: string;
  number: number | null;
  name: string;
  players: { id: string; first_name: string; last_name: string }[];
};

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
  const [pendingRes, confirmed, waitlisted, badges] = await Promise.all([
    supabase
      .from("teams")
      .select("id, number, name, players(id, first_name, last_name)")
      .eq("tournament_id", id)
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
    count("confirmed"),
    count("waitlisted"),
    readPlayerBadges(supabase, id),
  ]);
  // Liste illisible : signalée, jamais remplacée par un faux « 0 ».
  if (pendingRes.error) console.error("inscriptions en attente", pendingRes.error.message);
  const pendingFailed = Boolean(pendingRes.error);
  const pendingTeams = (pendingRes.data ?? []) as unknown as PendingTeam[];
  const pending = pendingFailed ? "—" : pendingTeams.length;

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

      <section className="flex flex-col gap-2" aria-labelledby="attente-h">
        <h2 id="attente-h" className="font-heading text-xl">
          Inscriptions en attente
        </h2>
        {pendingFailed ? (
          <p role="alert" className="text-sm">
            La liste des inscriptions en attente ne peut pas être chargée.
          </p>
        ) : pendingTeams.length === 0 ? (
          <p role="status" className="text-sm">
            Aucune inscription en attente.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {pendingTeams.map((tm) => (
              <li key={tm.id} className="flex flex-col gap-1 rounded border border-muted bg-surface p-3">
                <p className="font-semibold">
                  {tm.number !== null && <span className="font-mono">N° {tm.number} </span>}
                  <Link href={`/espace/tournois/${t.id}/equipes/${tm.id}`} className="text-primary underline">
                    {tm.name}
                  </Link>
                </p>
                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm" aria-label={`Joueur·ses : ${tm.name}`}>
                  {tm.players.map((p) => (
                    <li key={p.id} className="inline-flex min-w-0 items-center gap-1">
                      <span className="min-w-0 break-words">
                        {p.first_name} {p.last_name}
                      </span>
                      <PlayerLoyaltyBadges badge={badges.get(p.id)} />
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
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

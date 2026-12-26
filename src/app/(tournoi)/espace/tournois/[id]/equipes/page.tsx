import Link from "next/link";
import { TeamStatusButtons } from "@/components/espace/TeamStatusButtons";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Field";
import { PlayerLoyaltyBadges } from "@/components/loyalty/LoyaltyBadge";
import { hasLoyaltyBadge, readPlayerBadges } from "@/lib/loyalty/badges";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import {
  TEAM_STATUS_LABELS,
  TEAM_STATUSES,
  teamWarnings,
  toCategoryRule,
  type TeamStatus,
} from "@/lib/tournaments/teams";
import { countPriorityAreas } from "@/lib/tournaments/priority-areas";
import { promoteWaitlist } from "./actions";

type CategoryRow = {
  id: string;
  label: string;
  birth_year_min: number | null;
  birth_year_max: number | null;
  gender_rule: string;
};
type TeamRow = {
  id: string;
  number: number | null;
  name: string;
  organization: string;
  status: TeamStatus;
  category_id: string;
  players: { id: string; first_name: string; last_name: string; birth_date: string; gender: "F" | "M" | "X" | null; eligibility_waiver: string | null; in_qpv: boolean | null; in_frr: boolean | null }[];
};

export default async function TeamsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string; importees?: string; creees?: string; ignorees?: string | string[]; autres?: string; categorie?: string; statut?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok, importees, creees, ignorees, autres, categorie, statut } = await searchParams;
  const skipped = (Array.isArray(ignorees) ? ignorees : ignorees ? [ignorees] : []).slice(0, 20);
  const moreSkipped = /^[1-9][0-9]{0,3}$/.test(autres ?? "") ? Number(autres) : 0;
  const imported = /^\d{1,3}$/.test(importees ?? "") ? Number(importees) : null;
  const created = /^\d{1,3}$/.test(creees ?? "") ? Number(creees) : null;
  const { tournament: t } = await requireTournamentManager(id);

  const supabase = await createServerSupabase();
  const [cats, teamsRes, soloRes, badges] = await Promise.all([
    supabase
      .from("tournament_categories")
      .select("id, label, birth_year_min, birth_year_max, gender_rule")
      .eq("tournament_id", id)
      .order("sort_order"),
    supabase
      .from("teams")
      .select("id, number, name, organization, status, category_id, players(id, first_name, last_name, birth_date, gender, eligibility_waiver, in_qpv, in_frr)")
      .eq("tournament_id", id)
      .order("number", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true }),
    supabase
      .from("free_agents")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", id)
      .eq("status", "available"),
    readPlayerBadges(supabase, id),
  ]);
  const soloAvailable = soloRes.count ?? 0;
  const categories = (cats.data ?? []) as CategoryRow[];
  const allTeams = (teamsRes.data ?? []) as unknown as TeamRow[];
  const byCategory = new Map(categories.map((c) => [c.id, c]));

  const categoryFilter = categories.some((c) => c.id === categorie) ? categorie : "";
  const statusFilter = (TEAM_STATUSES as readonly string[]).includes(statut ?? "") ? statut : "";
  const teams = allTeams.filter(
    (tm) => (!categoryFilter || tm.category_id === categoryFilter) && (!statusFilter || tm.status === statusFilter),
  );
  const waitlisted = allTeams.filter((tm) => tm.status === "waitlisted").length;
  const today = new Date();
  const priority = countPriorityAreas(
    allTeams.filter((tm) => tm.status !== "rejected").flatMap((tm) => tm.players),
  );

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />
      {imported !== null && (
        <p role="status" className="rounded border border-primary bg-surface p-3 text-sm">
          Import terminé : {imported} équipe{imported > 1 ? "s" : ""} créée{imported > 1 ? "s" : ""}.
          {skipped.length > 0 && ` Déjà importées, ignorées : ${skipped.join(", ")}${moreSkipped > 0 ? ` … et ${moreSkipped} autre${moreSkipped > 1 ? "s" : ""}` : ""}.`}
        </p>
      )}

      {created !== null && (
        <p role="status" className="rounded border border-primary bg-surface p-3 text-sm">
          Composition validée : {created} équipe{created > 1 ? "s" : ""} créée{created > 1 ? "s" : ""} à partir des joueur·ses
          seul·es.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-xl">Équipes ({allTeams.length})</h2>
        <div className="flex flex-wrap gap-2">
          {waitlisted > 0 && (
            <form action={promoteWaitlist}>
              <input type="hidden" name="id" value={t.id} />
              <Button variant="secondary">Promouvoir la liste d&apos;attente</Button>
            </form>
          )}
          <Link
            href={`/espace/tournois/${t.id}/equipes/nouvelle`}
            className="rounded bg-primary px-3 py-2 text-sm font-semibold text-on-primary"
          >
            Ajouter une équipe
          </Link>
          <Link
            href={`/espace/tournois/${t.id}/equipes/import`}
            className="rounded border border-primary px-3 py-2 text-sm font-semibold text-primary"
          >
            Importer / modèle Excel
          </Link>
          <Link
            href={`/espace/tournois/${t.id}/equipes/libres`}
            className="rounded border border-primary px-3 py-2 text-sm font-semibold text-primary"
          >
            Joueur·ses seul·es ({soloAvailable})
          </Link>
        </div>
      </div>

      <p className="rounded border border-muted bg-surface p-3 text-sm">
        Quartiers prioritaires : {priority.qpv} joueur·ses en QPV · {priority.frr} en commune FRR (ex-ZRR) ·{" "}
        {priority.unknown} non déterminé·es
      </p>

      <form method="get" className="flex flex-wrap items-end gap-2" aria-label="Filtrer les équipes">
        <label className="flex flex-col gap-1 text-sm">
          Catégorie
          <Select name="categorie" defaultValue={categoryFilter}>
            <option value="">Toutes</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Statut
          <Select name="statut" defaultValue={statusFilter}>
            <option value="">Tous</option>
            {TEAM_STATUSES.map((s) => (
              <option key={s} value={s}>
                {TEAM_STATUS_LABELS[s]}
              </option>
            ))}
          </Select>
        </label>
        <Button variant="secondary">Filtrer</Button>
      </form>

      {teams.length === 0 ? (
        <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
          {allTeams.length === 0 ? "Aucune équipe inscrite pour le moment." : "Aucune équipe ne correspond à ces filtres."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {teams.map((tm) => {
            const category = byCategory.get(tm.category_id);
            const warnings = category
              ? teamWarnings(
                  tm.players.map((p) => ({
                    id: p.id,
                    birthDate: p.birth_date,
                    gender: p.gender,
                    eligibilityWaiver: p.eligibility_waiver,
                  })),
                  toCategoryRule(category),
                  today,
                ).length
              : 0;
            const loyal = tm.players.filter((p) => hasLoyaltyBadge(badges.get(p.id)));
            return (
              <li key={tm.id} className="flex flex-col gap-2 rounded border border-muted bg-surface p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold">
                    <span className="font-mono">{tm.number !== null ? `N° ${tm.number}` : "N° —"}</span>{" "}
                    <Link href={`/espace/tournois/${t.id}/equipes/${tm.id}`} className="text-primary underline">
                      {tm.name}
                    </Link>
                  </p>
                  <span className="rounded border border-primary px-2 py-0.5 text-sm text-primary">
                    {TEAM_STATUS_LABELS[tm.status]}
                  </span>
                </div>
                <p className="text-sm text-muted">
                  {category?.label ?? "Catégorie inconnue"}
                  {tm.organization ? ` · ${tm.organization}` : ""} · {tm.players.length} joueur·se
                  {tm.players.length > 1 ? "s" : ""}
                </p>
                {loyal.length > 0 && (
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm" aria-label={`Fidélité : ${tm.name}`}>
                    {loyal.map((p) => (
                      <li key={p.id} className="inline-flex min-w-0 items-center gap-1">
                        <span className="min-w-0 break-words">
                          {p.first_name} {p.last_name}
                        </span>
                        <PlayerLoyaltyBadges badge={badges.get(p.id)} />
                      </li>
                    ))}
                  </ul>
                )}
                {warnings > 0 && (
                  <p className="w-fit rounded border border-text px-2 py-0.5 text-sm font-semibold">
                    <span aria-hidden="true">⚠ </span>
                    {warnings} avertissement{warnings > 1 ? "s" : ""} d&apos;éligibilité
                  </p>
                )}
                <TeamStatusButtons
                  tournamentId={t.id}
                  teamId={tm.id}
                  teamName={tm.name}
                  status={tm.status}
                  from="liste"
                />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

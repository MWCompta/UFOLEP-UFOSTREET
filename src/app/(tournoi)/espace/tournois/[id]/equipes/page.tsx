import Link from "next/link";
import type { ReactNode } from "react";
import { TeamStatusButtons } from "@/components/espace/TeamStatusButtons";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { TeamStatusTag } from "@/components/espace/TeamStatusTag";
import { Button, buttonClass } from "@/components/ui/Button";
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

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Lien de filtre : mêmes paramètres d'URL que l'ancien formulaire (`categorie`, `statut`). */
function filterHref(tournamentId: string, categorie: string, statut: string): string {
  const q = new URLSearchParams();
  if (categorie) q.set("categorie", categorie);
  if (statut) q.set("statut", statut);
  const qs = q.toString();
  return `/espace/tournois/${tournamentId}/equipes${qs ? `?${qs}` : ""}`;
}

/** Pastille de filtre : active en noir et jaune (`aria-current`). */
function FilterChip({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={`inline-flex min-h-11 items-center gap-1.5 border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        active ? "bg-primary text-secondary" : "bg-background text-text hover:bg-secondary"
      }`}
    >
      {children}
    </Link>
  );
}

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

  const categoryFilter = categories.find((c) => c.id === categorie)?.id ?? "";
  const statusFilter = TEAM_STATUSES.find((s) => s === statut) ?? "";
  const teams = allTeams.filter(
    (tm) => (!categoryFilter || tm.category_id === categoryFilter) && (!statusFilter || tm.status === statusFilter),
  );
  const statusCounts = new Map<string, number>();
  for (const tm of allTeams)
    if (!categoryFilter || tm.category_id === categoryFilter) statusCounts.set(tm.status, (statusCounts.get(tm.status) ?? 0) + 1);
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

      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 className="font-heading text-5xl leading-none">{plural(allTeams.length, "équipe")}</h2>
        <div className="flex flex-wrap gap-3 print:hidden">
          {waitlisted > 0 && (
            <form action={promoteWaitlist}>
              <input type="hidden" name="id" value={t.id} />
              <Button variant="secondary">Promouvoir la liste d&apos;attente</Button>
            </form>
          )}
          <Link href={`/espace/tournois/${t.id}/equipes/nouvelle`} className={buttonClass("primary")}>
            <span aria-hidden="true">+</span> Ajouter une équipe
          </Link>
          <Link href={`/espace/tournois/${t.id}/equipes/import`} className={buttonClass("neutral")}>
            Importer / modèle Excel
          </Link>
          <Link href={`/espace/tournois/${t.id}/equipes/libres`} className={buttonClass("neutral")}>
            Joueur·ses seul·es ({soloAvailable})
          </Link>
        </div>
      </div>

      <p className="border-2 border-primary bg-background px-4 py-3 text-sm">
        Quartiers prioritaires : {priority.qpv} joueur·ses en QPV · {priority.frr} en commune FRR (ex-ZRR) ·{" "}
        {priority.unknown} non déterminé·es
      </p>

      <nav aria-label="Filtrer les équipes" className="flex flex-wrap items-center gap-x-3 gap-y-2 print:hidden">
        <span className="font-heading text-lg leading-none">Filtrer</span>
        <ul aria-label="Catégorie" className="flex flex-wrap gap-2">
          {[{ id: "", label: "Toutes" }, ...categories].map((c) => (
            <li key={c.id || "toutes"}>
              <FilterChip href={filterHref(t.id, c.id, statusFilter)} active={categoryFilter === c.id}>
                {c.label}
              </FilterChip>
            </li>
          ))}
        </ul>
        <ul aria-label="Statut" className="flex flex-wrap gap-2 sm:border-l-2 sm:border-primary sm:pl-3">
          <li>
            <FilterChip href={filterHref(t.id, categoryFilter, "")} active={statusFilter === ""}>
              Tous
            </FilterChip>
          </li>
          {TEAM_STATUSES.map((s) => (
            <li key={s}>
              <FilterChip href={filterHref(t.id, categoryFilter, s)} active={statusFilter === s}>
                {TEAM_STATUS_LABELS[s]} <span className="opacity-70">{statusCounts.get(s) ?? 0}</span>
              </FilterChip>
            </li>
          ))}
        </ul>
      </nav>

      {teams.length === 0 ? (
        <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
          {allTeams.length === 0 ? "Aucune équipe inscrite pour le moment." : "Aucune équipe ne correspond à ces filtres."}
        </p>
      ) : (
        <ul className="grid gap-5 md:grid-cols-2 print:grid-cols-1 print:gap-2">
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
              <li key={tm.id} className="panel flex print:break-inside-avoid print:shadow-none">
                <p className="bg-wall flex w-16 shrink-0 flex-col items-center justify-center font-heading leading-none text-secondary sm:w-[4.5rem] print:border-r-2 print:border-primary print:bg-transparent print:bg-none print:text-text">
                  <span className="text-sm">N°</span> <span className="text-4xl">{tm.number ?? "—"}</span>
                </p>
                <div className="flex min-w-0 flex-1 flex-col gap-2 px-4 py-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="min-w-0 font-heading text-3xl leading-none break-words">
                      <Link
                        href={`/espace/tournois/${t.id}/equipes/${tm.id}`}
                        className="hover:underline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      >
                        {tm.name}
                      </Link>
                    </h3>
                    <TeamStatusTag status={tm.status} />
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
                    <p className="w-fit border-2 border-accent px-2 py-0.5 text-sm font-semibold text-accent">
                      <span aria-hidden="true">⚠ </span>
                      {warnings} avertissement{warnings > 1 ? "s" : ""} d&apos;éligibilité
                    </p>
                  )}
                  <div className="print:hidden">
                    <TeamStatusButtons
                      tournamentId={t.id}
                      teamId={tm.id}
                      teamName={tm.name}
                      status={tm.status}
                      from="liste"
                    />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

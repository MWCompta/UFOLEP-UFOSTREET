import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { LiveStrip } from "@/components/live/LiveStrip";
import { CardUsageProvider } from "@/components/results/CardUsage";
import { MatchEntry } from "@/components/results/MatchEntry";
import { arrangeMatches, loadEntryPage, type EntryMatch } from "@/lib/results/load";
import { createServerSupabase } from "@/lib/supabase/server";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { STAFF_ROLES } from "@/lib/tournaments/staff";
import { saveMatchResult } from "./actions";

export const metadata: Metadata = {
  title: "Saisie des résultats",
  robots: { index: false, follow: false },
};

const accessSchema = z.object({
  tournament_id: z.string().uuid(),
  tournament_name: z.string(),
  staff_role: z.enum(STAFF_ROLES),
  workshop_ids: z.array(z.string()),
  display_name: z.string(),
});

const SCORING_ROLES = ["scorer", "scorekeeper", "full"] as const;
const TABLE_ROLES = ["scorekeeper", "full"] as const;

const hhmm = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-xl flex-col gap-4 p-4 md:my-8 md:p-6">
      <Link href="/staff" className="text-sm text-primary underline">
        Accès staff
      </Link>
      <h1 className="font-heading text-3xl">Saisie des résultats</h1>
      {children}
    </main>
  );
}

function Notice({ children, alert = false }: { children: React.ReactNode; alert?: boolean }) {
  return (
    <p role={alert ? "alert" : "status"} className="rounded border border-muted bg-surface p-3 text-sm">
      {children}
    </p>
  );
}

export default async function EntryPage({ searchParams }: { searchParams: Promise<{ t?: string; atelier?: string }> }) {
  const { t, atelier } = await searchParams;
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user?.is_anonymous)
    return (
      <Shell>
        <Notice alert>Accès expiré ou révoqué.</Notice>
      </Shell>
    );

  const { data } = await supabase.rpc("staff_context");
  const parsed = z.array(accessSchema).safeParse(data ?? []);
  const accesses = parsed.success
    ? parsed.data.filter((a) => (SCORING_ROLES as readonly string[]).includes(a.staff_role))
    : [];
  if (accesses.length === 0)
    return (
      <Shell>
        <Notice alert>Aucun accès de saisie des résultats actif.</Notice>
      </Shell>
    );

  const tournamentId = accesses.some((a) => a.tournament_id === t) ? (t as string) : accesses[0].tournament_id;
  const mine = accesses.filter((a) => a.tournament_id === tournamentId);
  const table = mine.some((a) => (TABLE_ROLES as readonly string[]).includes(a.staff_role));
  const scorerWorkshops = new Set(mine.filter((a) => a.staff_role === "scorer").flatMap((a) => a.workshop_ids));
  const tournaments = [...new Map(accesses.map((a) => [a.tournament_id, a.tournament_name])).entries()];

  const loaded = await loadEntryPage(tournamentId);
  const header = (
    <>
      {tournaments.length > 1 && (
        <nav aria-label="Tournois" className="flex flex-wrap gap-2 text-sm">
          {tournaments.map(([id, name]) => (
            <Link
              key={id}
              href={`/staff/saisie?t=${id}`}
              aria-current={id === tournamentId ? "page" : undefined}
              className={id === tournamentId ? "font-semibold underline" : "text-primary underline"}
            >
              {name}
            </Link>
          ))}
        </nav>
      )}
      <p className="text-sm text-muted">{mine[0].tournament_name}</p>
    </>
  );
  if (!loaded.ok)
    return (
      <Shell>
        {header}
        <Notice alert>
          {loaded.code === "RESULTS_CLOSED"
            ? "Le planning n'est pas encore publié : rien à saisir pour l'instant."
            : tournamentErrorMessage(loaded.code)}
        </Notice>
      </Shell>
    );
  const page = loaded.page;

  if (page.status !== "in_progress")
    return (
      <Shell>
        {header}
        <Notice>
          {page.status === "finished" || page.status === "archived"
            ? "Le tournoi est terminé : les résultats ne se saisissent plus."
            : "La saisie ouvrira quand l'organisation aura démarré le tournoi."}
        </Notice>
      </Shell>
    );
  if (!table && page.scoringBy === "table")
    return (
      <Shell>
        {header}
        <Notice>Pour ce tournoi, les résultats sont saisis par la table de marque seule.</Notice>
      </Shell>
    );

  const visible = page.matches.filter((m) => table || scorerWorkshops.has(m.workshopId));
  const workshops = [...new Map(visible.map((m) => [m.workshopId, m.workshopLabel])).entries()].sort((a, b) =>
    a[1].localeCompare(b[1], "fr"),
  );
  if (workshops.length === 0)
    return (
      <Shell>
        {header}
        <Notice>Aucune rencontre à saisir sur vos ateliers.</Notice>
      </Shell>
    );
  const workshopId = workshops.some(([id]) => id === atelier) ? (atelier as string) : workshops[0][0];
  const closed = new Set(page.closedWorkshopIds);
  // Horaires, délais et tour en cours : planning décalé du retard (loadEntryPage).
  const now = new Date();
  const { current, previous, upcoming } = arrangeMatches(
    visible.filter((m) => m.workshopId === workshopId),
    page.snapshot,
    now,
  );

  const titleOf = (m: EntryMatch) =>
    `${m.slotLabel}${m.start && m.end ? ` · ${hhmm.format(new Date(m.start))} – ${hhmm.format(new Date(m.end))}` : ""} · ${m.workshopLabel}`;
  const entry = (m: EntryMatch) =>
    closed.has(m.workshopId) ? (
      <article key={m.matchId} aria-label={titleOf(m)} className="rounded border border-dashed border-muted p-3">
        <h2 className="font-semibold line-through">{titleOf(m)}</h2>
        <p className="text-sm">
          <strong>Atelier fermé</strong> : cette rencontre ne se saisit pas et ne compte pas au classement.
        </p>
      </article>
    ) : m.rule ? (
      <MatchEntry
        key={m.matchId}
        tournamentId={tournamentId}
        matchId={m.matchId}
        title={titleOf(m)}
        subtitle={[m.categoryLabel, m.locationLabel].filter(Boolean).join(" · ")}
        rule={m.rule}
        teams={m.teams}
        current={m.current}
        forfeitTeamIds={m.forfeitTeamIds}
        deadline={m.deadline}
        late={m.deadline === null || now.getTime() >= Date.parse(m.deadline)}
        table={table}
        settings={page.settings}
        saveAction={saveMatchResult}
      />
    ) : (
      <Notice key={m.matchId} alert>
        {m.slotLabel} · {m.workshopLabel} : barème de l&apos;atelier illisible, saisie impossible.
      </Notice>
    );

  return (
    <Shell>
      {header}
      {page.slug && (
        <LiveStrip
          slug={page.slug}
          snapshot={{
            timeline: page.snapshot.timeline.map((e) => ({
              dayIndex: e.dayIndex,
              round: e.round,
              breakIndex: e.breakIndex,
              label: e.label,
            })),
            days: page.snapshot.days.map((d) => ({ dayIndex: d.dayIndex, date: d.date })),
          }}
        />
      )}
      {workshops.length > 1 && (
        <nav aria-label="Ateliers" className="flex flex-wrap gap-2">
          {workshops.map(([id, label]) => (
            <Link
              key={id}
              href={`/staff/saisie?t=${tournamentId}&atelier=${id}`}
              aria-current={id === workshopId ? "page" : undefined}
              className={`min-h-11 rounded border px-3 py-2 text-sm font-semibold ${
                id === workshopId ? "border-primary bg-primary text-on-primary" : "border-primary text-primary"
              }`}
            >
              {label}
              {closed.has(id) ? " (fermé)" : ""}
            </Link>
          ))}
        </nav>
      )}
      {closed.has(workshopId) && (
        <Notice alert>
          Atelier fermé par la table de marque : ses rencontres ne se saisissent plus et ne comptent pas au classement.
        </Notice>
      )}
      {/* Recréé à chaque rendu serveur : les cartes restantes lues en base repartent à jour. */}
      <CardUsageProvider key={now.toISOString()}>
        <section aria-label="En cours" className="flex flex-col gap-3">
          {current.length > 0 ? current.map(entry) : <Notice>Aucune rencontre en cours sur cet atelier.</Notice>}
        </section>
        {previous.length > 0 && (
          <details className="rounded border border-muted px-3 py-1">
            <summary className="cursor-pointer py-2 font-semibold">Tours précédents ({previous.length})</summary>
            <div className="mb-2 mt-1 flex flex-col gap-3">{previous.map(entry)}</div>
          </details>
        )}
        {upcoming.length > 0 && (
          <details className="rounded border border-muted px-3 py-1">
            <summary className="cursor-pointer py-2 font-semibold">À venir ({upcoming.length})</summary>
            <div className="mb-2 mt-1 flex flex-col gap-3">{upcoming.map(entry)}</div>
          </details>
        )}
      </CardUsageProvider>
    </Shell>
  );
}

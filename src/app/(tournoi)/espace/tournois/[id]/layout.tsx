import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ArchivedBanner } from "@/components/espace/ArchivedBanner";
import { TournamentTabs } from "@/components/espace/TournamentTabs";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { STATUS_LABELS } from "@/domain/tournament/status";
import { isSignedIn } from "@/lib/auth/session";
import { loadTournamentBrand } from "@/lib/brand/tournament-brand";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { createServerSupabase } from "@/lib/supabase/server";

async function TournamentShell({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: ReactNode;
}) {
  const { id } = await params;
  const { tournament } = await requireTournamentManager(id);
  const supabase = await createServerSupabase();
  const [categories, workshops, publishedSchedule] = await Promise.all([
    supabase.from("tournament_categories").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    supabase.from("workshops").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    // Planning en ligne : instantané publié présent (sans le charger).
    supabase
      .from("schedules")
      .select("tournament_id", { count: "exact", head: true })
      .eq("tournament_id", id)
      .not("published_snapshot", "is", null),
  ]);

  const checklist = [
    { label: "Au moins une catégorie", done: (categories.count ?? 0) >= 1, href: "categories" },
    { label: "Au moins un atelier", done: (workshops.count ?? 0) >= 1, href: "ateliers" },
    { label: "Format de phase finale choisi", done: tournament.finalsValid && tournament.settings.configured.format, href: "format" },
    { label: "Inscriptions paramétrées", done: tournament.settingsValid && tournament.settings.configured.registration, href: "inscriptions" },
    { label: "Planning publié", done: (publishedSchedule.count ?? 0) >= 1, href: "planning" },
  ];

  return (
    <main className="panel mx-auto print:m-0 print:w-full print:max-w-none print:border-0 print:p-0 print:shadow-none my-4 flex w-[calc(100%-1.5rem)] max-w-4xl flex-col gap-4 p-4 md:my-8 md:p-6">
      <Link href="/espace/tournois" className="text-sm text-primary underline print:hidden">
        Mes tournois
      </Link>
      <header className="flex flex-wrap items-center print:hidden justify-between gap-2">
        <h1 className="font-heading text-3xl">{tournament.name}</h1>
        <span className="rounded border border-primary px-2 py-1 text-sm text-primary">
          {STATUS_LABELS[tournament.status]}
        </span>
      </header>
      <div className="print:hidden">
        <TournamentTabs tournamentId={id} status={tournament.status} />
      </div>
      {tournament.status === "archived" && <ArchivedBanner />}
      <section aria-label="Liste de contrôle" className="print:hidden rounded border border-muted bg-surface p-3">
        <h2 className="mb-2 text-sm font-semibold">Préparation du tournoi</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {checklist.map((c) => (
            <li key={c.href} className="flex items-center gap-2">
              <span aria-hidden="true">{c.done ? "✓" : "○"}</span>
              {c.done ? (
                <span>
                  {c.label} <span className="sr-only">(fait)</span>
                </span>
              ) : (
                <Link href={`/espace/tournois/${id}/${c.href}`} className="text-primary underline">
                  {c.label} <span className="text-muted">(à faire)</span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>
      <div className="flex flex-col gap-6">{children}</div>
    </main>
  );
}

/**
 * Habillage avec le logo de la structure, hors de l'attente du tableau de bord (bandeau stable).
 * Tournoi illisible ou non géré : pas de logo ; `TournamentShell` répond alors 404.
 */
export default async function TournamentLayout({
  params,
  children,
}: {
  params: Promise<{ id: string }>;
  children: ReactNode;
}) {
  const { id } = await params;
  const supabase = await createServerSupabase();
  const [{ structure }, signedIn] = await Promise.all([loadTournamentBrand(supabase, id), isSignedIn()]);
  return (
    <SiteChrome structure={structure} signedIn={signedIn}>
      <Suspense fallback={<p className="p-6">Chargement…</p>}>
        <TournamentShell params={params}>{children}</TournamentShell>
      </Suspense>
    </SiteChrome>
  );
}

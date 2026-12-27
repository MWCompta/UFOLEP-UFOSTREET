import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ArchivedBanner } from "@/components/espace/ArchivedBanner";
import { PrepSteps } from "@/components/espace/PrepSteps";
import { TournamentTabs } from "@/components/espace/TournamentTabs";
import { TourLauncher } from "@/components/tutorial/TourLauncher";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { StructureImage } from "@/components/theme/StructureImage";
import { buttonClass } from "@/components/ui/Button";
import { StatusTag } from "@/components/ui/StatusTag";
import { BRAND } from "@/lib/brand/assets";
import { isSignedIn } from "@/lib/auth/session";
import { loadTournamentBrand } from "@/lib/brand/tournament-brand";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { loadPreparation } from "@/lib/tournaments/preparation";
import { createServerSupabase } from "@/lib/supabase/server";
import { visualPublicUrl } from "@/lib/visuals/paths";

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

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
  const [steps, categories, teams] = await Promise.all([
    loadPreparation(supabase, tournament),
    supabase.from("tournament_categories").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    supabase.from("teams").select("id", { count: "exact", head: true }).eq("tournament_id", id),
  ]);
  const posterUrl = visualPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, tournament.posterImagePath);
  const summary = [
    tournament.location,
    plural(categories.count ?? 0, "catégorie"),
    plural(teams.count ?? 0, "équipe"),
  ].filter(Boolean);
  const done = steps.filter((s) => s.done).length;

  return (
    <main className="flex flex-1 flex-col">
      <header className="bg-wall border-t border-white/20 text-on-primary print:hidden">
        <div className="mx-auto flex w-full max-w-6xl flex-col px-4 pt-5">
          <Link
            href="/espace/tournois"
            className="flex min-h-11 w-fit items-center gap-1 text-sm font-semibold text-secondary hover:underline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span aria-hidden="true">←</span> Mes tournois
          </Link>
          <div className="flex flex-col gap-5 pb-5 md:flex-row md:items-end md:gap-7">
            {posterUrl && (
              <StructureImage
                key={posterUrl}
                src={posterUrl}
                alt={`Affiche du tournoi ${tournament.name}`}
                className="hidden h-34 w-24 shrink-0 -rotate-2 border-2 border-white object-cover sm:block"
              />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={BRAND.ufostreet.white} alt="UFOSTREET" className="h-8 w-auto sm:h-10" />
                <span data-tour="statut">
                  <StatusTag status={tournament.status} />
                </span>
              </div>
              <h1 className="font-heading text-5xl leading-[0.9] font-normal break-words sm:text-6xl">{tournament.name}</h1>
              <p className="text-sm text-on-primary/80">{summary.join(" · ")}</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href={`/t/${tournament.slug}`} className={`${buttonClass("secondary")} border-white! shadow-none!`}>
                Page publique
              </Link>
              <Link href={`/staff/table?t=${tournament.id}`} data-tour="table-de-marque" className={`${buttonClass("primary")} shadow-[4px_4px_0_var(--color-accent)]!`}>
                Table de marque
              </Link>
            </div>
          </div>
          <TournamentTabs tournamentId={id} status={tournament.status} />
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-7 print:max-w-none print:p-0">
        {tournament.status === "archived" && <ArchivedBanner />}
        <section
          aria-label="Liste de contrôle"
          className="panel flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:gap-6 print:hidden"
        >
          <h2 className="font-heading text-2xl leading-none whitespace-nowrap">
            Préparation · {done} / {steps.length}
          </h2>
          <PrepSteps tournamentId={id} steps={steps} />
        </section>
        <div className="flex flex-col gap-6">{children}</div>
      </div>
      <TourLauncher tour="premier_tournoi" />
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

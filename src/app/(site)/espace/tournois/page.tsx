import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TournamentCard } from "@/components/espace/TournamentCard";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { buttonClass } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { getSessionUser } from "@/lib/auth/session";
import { isArchitect } from "@/lib/auth/session-model";
import { loadManagedTournaments, loadProgress } from "@/lib/espace/dashboard";
import { managedCommitteeIds } from "@/lib/tournaments/access";
import { createServerSupabase } from "@/lib/supabase/server";
import { visualPublicUrl } from "@/lib/visuals/paths";

async function ListContent({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  if (!isArchitect(user) && managedCommitteeIds(user).length === 0) redirect("/espace");
  const { erreur, ok } = await searchParams;

  const supabase = await createServerSupabase();
  const managed = await loadManagedTournaments(supabase, user);
  const progress = await loadProgress(
    supabase,
    managed.map((m) => m.tournament),
  );
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <SectionTitle as="h1" brush="tournois">
          Mes
        </SectionTitle>
        <Link href="/espace/tournois/nouveau" className={buttonClass("primary")}>
          <span aria-hidden="true">+</span> Créer un tournoi
        </Link>
      </header>
      <TournamentFlash erreur={erreur} ok={ok} />
      {managed.length === 0 ? (
        <EmptyState
          title="Aucun tournoi pour le moment"
          text="Créez votre premier tournoi pour commencer."
          action={
            <Link href="/espace/tournois/nouveau" className={buttonClass("primary")}>
              Créer un tournoi
            </Link>
          }
        />
      ) : (
        <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3">
          {managed.map((m) => (
            <TournamentCard
              key={m.tournament.id}
              tournament={m.tournament}
              teams={m.teams}
              progress={progress.get(m.tournament.id)}
              posterUrl={visualPublicUrl(base, m.tournament.posterImagePath)}
            />
          ))}
        </div>
      )}
      <Link href="/espace" className="self-start text-sm font-semibold underline">
        Retour à mon espace
      </Link>
    </>
  );
}

export default function TournoisPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 pt-8 pb-14">
      <Suspense fallback={<p>Chargement…</p>}>
        <ListContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TodoList } from "@/components/espace/TodoList";
import { TournamentCard } from "@/components/espace/TournamentCard";
import { TourLauncher } from "@/components/tutorial/TourLauncher";
import { buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHero } from "@/components/ui/PageHero";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { StatTile } from "@/components/ui/StatTile";
import { getSessionUser } from "@/lib/auth/session";
import { hasManagerRole, isArchitect } from "@/lib/auth/session-model";
import {
  buildTodos,
  DASHBOARD_VIEWS,
  inView,
  loadManagedTournaments,
  loadProgress,
  loadSeasonContext,
  parseView,
  type SeasonSummary,
} from "@/lib/espace/dashboard";
import { createServerSupabase } from "@/lib/supabase/server";
import { visualPublicUrl } from "@/lib/visuals/paths";
import { signOut } from "@/app/(site)/connexion/actions";

async function AccessRequestState({ userId }: { userId: string }) {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("access_requests")
    .select("status, decision_note, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (data?.status === "pending") {
    return <p>Votre demande d&apos;accès est en attente de validation.</p>;
  }
  if (data?.status === "rejected") {
    return (
      <div className="flex flex-col gap-2">
        <p>Votre demande d&apos;accès a été refusée.</p>
        {data.decision_note && <p className="text-muted">Motif : {data.decision_note}</p>}
        <Link href="/demande-acces" className="font-semibold underline">
          Déposer une nouvelle demande
        </Link>
      </div>
    );
  }
  return (
    <p>
      Vous n&apos;avez pas encore d&apos;accès organisateur.{" "}
      <Link href="/demande-acces" className="font-semibold underline">
        Demander un accès
      </Link>
    </p>
  );
}

const num = (n: number | null) => (n === null ? "—" : n.toLocaleString("fr-FR"));
const percent = (share: number | null) => (share === null ? "—" : `${Math.round(share * 100)} %`);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

function SeasonBars({ season }: { season: SeasonSummary }) {
  const bars = [
    { label: "Filles", value: season.girls, color: "bg-secondary" },
    { label: "QPV", value: season.qpv, color: "bg-accent" },
    { label: "Fidèles", value: season.returning, color: "bg-white" },
  ];
  return (
    <Card dark className="flex flex-col gap-3">
      <h2 className="font-heading text-3xl leading-none font-normal text-secondary">Votre saison {season.label}</h2>
      <dl className="flex flex-col gap-2.5">
        {bars.map((b) => (
          <div key={b.label} className="flex items-center gap-2.5 text-sm">
            <dt className="w-20 shrink-0">{b.label}</dt>
            <dd className="flex min-w-0 flex-1 items-center gap-2.5">
              <span aria-hidden="true" className="h-4 min-w-0 flex-1">
                {b.value !== null && b.value > 0 && (
                  <span className={`block h-full border-2 border-white ${b.color}`} style={{ width: `${Math.round(b.value * 100)}%` }} />
                )}
              </span>
              <span className="w-14 shrink-0 text-right font-heading text-xl leading-none">{percent(b.value)}</span>
            </dd>
          </div>
        ))}
      </dl>
      <Link href="/espace/saison" className="self-start text-sm font-bold text-secondary underline">
        Voir le tableau de bord complet <span aria-hidden="true">→</span>
      </Link>
    </Card>
  );
}

type SearchParams = Promise<{ supprime?: string; vue?: string; visite?: string }>;

async function EspaceContent({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");

  const architect = isArchitect(user);
  const isTournamentManager = architect || user.roles.some((r) => r.role === "tournament_manager");
  const seasonAccess =
    architect ||
    user.roles.some((r) => (r.role === "committee_manager" || r.role === "tournament_manager") && r.committeeId !== null);
  const { supprime, vue, visite } = await searchParams;
  const view = parseView(vue);
  const firstName = user.firstName?.trim() || user.email;

  const supabase = await createServerSupabase();
  const [{ managed, progress }, context] = await Promise.all([
    (async () => {
      const managed = isTournamentManager ? await loadManagedTournaments(supabase, user) : [];
      return { managed, progress: await loadProgress(supabase, managed) };
    })(),
    loadSeasonContext(supabase, user, seasonAccess),
  ]);

  const facts = managed.flatMap((m) => progress.get(m.tournament.id)?.facts ?? []);
  const todos = buildTodos(facts);
  const pendingTotal = facts.reduce((sum, f) => sum + f.pendingTeams, 0);
  const shown = managed.filter((m) => inView(m.tournament.status, view));
  const inPrep = managed.filter((m) => ["draft", "registration_open", "registration_closed"].includes(m.tournament.status)).length;
  const toClose = managed.filter((m) => m.tournament.status === "finished").length;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const season = context.season;

  return (
    <>
      <PageHero
        eyebrow={user.roles.length > 0 ? context.roleLabel : "Mon espace"}
        title={`Bonjour ${firstName}`}
        actions={
          <>
            {isTournamentManager && (
              <Link href="/espace/tournois/nouveau" data-tour="creer-tournoi" className={buttonClass("primary")}>
                <span aria-hidden="true">+</span> Créer un tournoi
              </Link>
            )}
            {seasonAccess && (
              <Link href="/espace/saison" data-tour="saison" className={buttonClass("neutral")}>
                Tableau de saison
              </Link>
            )}
            {hasManagerRole(user) && (
              <Link href="/espace/aide" data-tour="aide" className={buttonClass("neutral")}>
                Aide
              </Link>
            )}
            <form action={signOut}>
              <button
                type="submit"
                className="min-h-11 px-2 text-sm font-semibold text-on-primary underline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Se déconnecter
              </button>
            </form>
          </>
        }
      >
        {isTournamentManager && managed.length > 0 && (
          <p>
            {[
              inPrep > 0 ? `${plural(inPrep, "tournoi", "tournois")} en préparation` : null,
              toClose > 0 ? `${toClose} à clôturer` : null,
            ]
              .filter(Boolean)
              .join(", ")}
            {inPrep + toClose > 0 ? ". " : ""}Voici où vous en êtes.
          </p>
        )}
      </PageHero>

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-9 px-4 pt-8 pb-14">
        {supprime === "1" && (
          <p role="status" className="panel p-3 text-sm font-semibold">
            Tournoi supprimé.
          </p>
        )}

        {seasonAccess && (
          <section aria-label="Chiffres clés de la saison" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile value={num(season?.tournaments ?? null)} label="Tournois cette saison" />
            <StatTile value={num(season?.teams ?? null)} label="Équipes inscrites" />
            <StatTile value={num(isTournamentManager ? pendingTotal : null)} label="Inscriptions à valider" tone="red" />
            <StatTile value={num(season?.participants ?? null)} label="Jeunes touchés" tone="dark" />
          </section>
        )}

        {isTournamentManager && (
          <section data-tour="mes-tournois" className="flex flex-col gap-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <SectionTitle brush="tournois">Mes</SectionTitle>
              {managed.length > 0 && (
                <nav aria-label="Filtrer mes tournois" className="flex flex-wrap gap-2">
                  {DASHBOARD_VIEWS.map((v) => {
                    const active = v.value === view;
                    return (
                      <Link
                        key={v.value}
                        href={v.value === "a-venir" ? "/espace" : `/espace?vue=${v.value}`}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-11 items-center border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                          active ? "bg-primary text-secondary" : "bg-background text-text"
                        }`}
                      >
                        {v.label}
                      </Link>
                    );
                  })}
                </nav>
              )}
            </div>
            {managed.length === 0 ? (
              <EmptyState
                title="Aucun tournoi pour le moment"
                text="Créez votre premier tournoi : vous le préparerez ensuite étape par étape (catégories, ateliers, format, inscriptions, planning)."
                action={
                  <Link href="/espace/tournois/nouveau" className={buttonClass("primary")}>
                    Créer un tournoi
                  </Link>
                }
              />
            ) : shown.length === 0 ? (
              <p className="text-sm">Aucun tournoi dans cette liste.</p>
            ) : (
              <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((m) => (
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
            <Link href="/espace/tournois" className="self-start text-sm font-semibold underline">
              Gérer mes tournois
            </Link>
          </section>
        )}

        {(isTournamentManager || season) && (
          <div className="grid gap-7 md:grid-cols-2">
            {isTournamentManager && managed.length > 0 && (
              <div data-tour="a-faire">
                <TodoList items={todos} />
              </div>
            )}
            {season && <SeasonBars season={season} />}
          </div>
        )}

        {architect && (
          <Card className="flex flex-col items-start gap-3">
            <h2 className="font-heading text-3xl leading-none font-normal">Administration</h2>
            <Link href="/admin/demandes" className={buttonClass("secondary")}>
              Administration de la plateforme
            </Link>
          </Card>
        )}

        {user.roles.length === 0 && (
          <Card className="flex flex-col gap-3">
            <h2 className="font-heading text-3xl leading-none font-normal">Demande d&apos;accès</h2>
            <AccessRequestState userId={user.id} />
          </Card>
        )}
      </div>
      <TourLauncher tour="decouverte" replay={visite === "decouverte"} />
    </>
  );
}

export default function EspacePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="flex flex-1 flex-col">
      <Suspense fallback={<p className="p-6">Chargement…</p>}>
        <EspaceContent searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

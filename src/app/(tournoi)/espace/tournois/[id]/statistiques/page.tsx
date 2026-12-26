import Link from "next/link";
import { notFound } from "next/navigation";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { ManagerStats } from "@/components/stats/ManagerStats";
import { buttonClass } from "@/components/ui/Button";
import { isClosed } from "@/domain/tournament/status";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadSiteTheme } from "@/lib/theme/program-theme";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { publicPeriod } from "@/lib/tournaments/upcoming";
import { visualPublicUrl } from "@/lib/visuals/paths";

/**
 * Onglet « Statistiques » (spec module 6b § 6.6) : tout statut sauf brouillon ; chargé du tournoi ou
 * architecte. Lectures légères seulement (accès, statut, catégories, thème) : les statistiques sont
 * lues et calculées dans le navigateur (limite CPU des Workers).
 */
export default async function StatisticsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { tournament: t } = await requireTournamentManager(id);
  if (t.status === "draft") notFound();

  const supabase = await createServerSupabase();
  const [{ data: rows, error }, theme] = await Promise.all([
    supabase.from("tournament_categories").select("id, label").eq("tournament_id", id).order("sort_order"),
    loadSiteTheme(),
  ]);
  if (error) console.error("tournament_categories", error.message);

  return (
    <>
      <section className="flex min-w-0 flex-wrap items-end justify-between gap-4">
        <h2 className="font-heading text-5xl leading-none">Statistiques</h2>
        <Link href={`/t/${t.slug}/statistiques`} className={buttonClass("neutral")}>
          Voir la page publique des statistiques
        </Link>
      </section>
      {error ? (
        <p role="alert" className={NOTICE.alert}>
          Les statistiques ne peuvent pas être chargées pour le moment. Réessayez plus tard.
        </p>
      ) : (
        <ManagerStats
          tournamentId={t.id}
          slug={t.slug}
          closed={isClosed(t.status)}
          categories={(rows ?? []) as { id: string; label: string }[]}
          tournament={{
            name: t.name, location: t.location, dates: publicPeriod(t.starts_on, t.ends_on),
            structureLogoUrl: visualPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, t.structureLogoPath),
          }}
          colors={{ primary: theme.colors.primary, onPrimary: theme.colors.onPrimary }}
        />
      )}
    </>
  );
}

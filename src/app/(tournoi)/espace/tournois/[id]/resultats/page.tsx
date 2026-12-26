import Link from "next/link";
import { notFound } from "next/navigation";
import { ArchiveTournament } from "@/components/closure/ArchiveTournament";
import { ExportButtons } from "@/components/closure/ExportButtons";
import { ClosureTools } from "@/components/closure/ClosureTools";
import { RecomputeTrophies } from "@/components/closure/RecomputeTrophies";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { NOTICE } from "@/components/ui/Notice";
import { buttonClass } from "@/components/ui/Button";
import { scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { isNationalQualifier } from "@/domain/tournament/settings";
import { isClosed } from "@/domain/tournament/status";
import { PARTICIPATING_STATUSES } from "@/lib/closure/excel";
import {
  DECISION_SELECT,
  QUALIFICATION_TEAM_SELECT,
  toDecisions,
  toQualificationTeams,
} from "@/lib/closure/qualification";
import { createServerSupabase } from "@/lib/supabase/server";
import { loadSiteTheme } from "@/lib/theme/program-theme";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { archiveInfo } from "@/lib/tournaments/archive";
import { publicPeriod } from "@/lib/tournaments/upcoming";
import { visualPublicUrl } from "@/lib/visuals/paths";
import { archiveTournament, recomputeTrophies } from "../actions";

/**
 * Onglet « Résultats » (spec module 6a § 5.2) : tournoi terminé, ou archivé en lecture seule ; chargé
 * du tournoi ou architecte. Lectures légères seulement : résultats, classeurs et palmarès sont
 * calculés dans le navigateur (limite CPU des Workers).
 */
export default async function ResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);
  if (!isClosed(t.status)) notFound();
  const structureLogoUrl = visualPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, t.structureLogoPath);
  const archived = t.status === "archived";

  const supabase = await createServerSupabase();
  const [{ data: rows, error }, decisionsRes, teamsRes, workshopsRes, theme, dueRes, suspendedRes] = await Promise.all([
    supabase.from("tournament_categories").select("id, label").eq("tournament_id", id).order("sort_order"),
    supabase.from("national_qualifications").select(DECISION_SELECT).eq("tournament_id", id),
    supabase
      .from("teams")
      .select(QUALIFICATION_TEAM_SELECT)
      .eq("tournament_id", id)
      .in("status", [...PARTICIPATING_STATUSES])
      .order("name"),
    supabase.from("workshops").select("id, rule").eq("tournament_id", id),
    loadSiteTheme(),
    // Archivage automatique (module 6c) : tournoi terminé seulement.
    archived ? null : supabase.rpc("archive_due_on", { p_tournament_id: id }),
    archived ? null : supabase.rpc("archive_suspended", { p_tournament_id: id }),
  ]);
  if (error) console.error("tournament_categories", error.message);
  const categories = error ? null : rows;
  if (decisionsRes.error) console.error("national_qualifications", decisionsRes.error.message);
  if (teamsRes.error) console.error("teams", teamsRes.error.message);
  const decisions = decisionsRes.error ? null : toDecisions(decisionsRes.data);
  const teams = teamsRes.error ? null : toQualificationTeams(teamsRes.data);
  if (workshopsRes.error) console.error("workshops", workshopsRes.error.message);
  if (dueRes?.error) console.error("archive_due_on", dueRes.error.message);
  if (suspendedRes?.error) console.error("archive_suspended", suspendedRes.error.message);
  // Lecture échouée : bouton seul, sans échéance ni suspension annoncée.
  const archiving =
    dueRes && suspendedRes && !dueRes.error && !suspendedRes.error
      ? archiveInfo({
          status: t.status,
          dueOn: typeof dueRes.data === "string" ? dueRes.data : null,
          suspended: suspendedRes.data === true,
        })
      : null;
  // Barèmes des ateliers (correction) ; illisible : la rencontre le signale.
  const rules: Record<string, ScoringRule | null> = {};
  for (const w of (workshopsRes.data ?? []) as { id: string; rule: unknown }[]) {
    const rule = scoringRuleSchema.safeParse(w.rule);
    rules[w.id] = rule.success ? rule.data : null;
  }

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />
      <section className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-heading text-5xl leading-none">Résultats</h2>
          <Link href={`/t/${t.slug}`} className={buttonClass("neutral")}>
            Voir la page publique des résultats
          </Link>
        </div>
        {archived && (
          <p role="status" className={NOTICE.info}>
            Tournoi archivé : consultation et exports seulement, plus aucune modification.
          </p>
        )}
      </section>

      {categories ? (
        <ExportButtons
          tournamentId={t.id}
          slug={t.slug}
          finalsFormat={t.finals.format}
          tournament={{
            name: t.name, location: t.location, dates: publicPeriod(t.starts_on, t.ends_on),
            structureLogoUrl,
          }}
          categories={categories}
          colors={{ primary: theme.colors.primary, onPrimary: theme.colors.onPrimary }}
        />
      ) : (
        // Catégories illisibles : aucun export (libellés et qualifiées seraient faux).
        <p role="alert" className={NOTICE.alert}>
          Les résultats ne peuvent pas être chargés pour le moment. Réessayez plus tard.
        </p>
      )}

      <ClosureTools
        qualification={
          // Non qualifiant pour la finale nationale : ni section, ni export, ni avertissement TIPO.
          !categories || !isNationalQualifier(t.settings)
            ? undefined
            : decisions && teams
              ? {
                  tournamentId: t.id,
                  slug: t.slug,
                  finalsFormat: t.finals.format,
                  categories,
                  structureLogoUrl,
                  decisions,
                  teams,
                  archived,
                }
              : null
        }
        correction={
          // Archivé : plus aucune correction. Ateliers illisibles : aucune correction (barèmes inconnus).
          archived || workshopsRes.error
            ? null
            : {
                tournamentId: t.id,
                slug: t.slug,
                settings: {
                  forfeitPoints: t.settings.forfeitPoints,
                  forfeitScore: t.settings.forfeitScore,
                  coachCards: t.settings.coachCards,
                },
                rules,
                tieBreak: t.finals.tieBreak,
              }
        }
      />

      {t.status === "finished" && <RecomputeTrophies tournamentId={t.id} recomputeTrophies={recomputeTrophies} />}

      {!archived && <ArchiveTournament tournamentId={t.id} info={archiving} archiveTournament={archiveTournament} />}
    </>
  );
}

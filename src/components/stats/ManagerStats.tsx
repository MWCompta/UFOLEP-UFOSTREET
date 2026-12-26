"use client";

import { useEffect, useRef, useState } from "react";
import { ExportAction } from "@/components/closure/ExportButtons";
import { Button } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { ExportError } from "@/lib/closure/export-error";
import { pdfFileName, type PdfTournament } from "@/lib/pdf/common";
import { downloadPdf } from "@/lib/pdf/download";
import { loadPdfMake } from "@/lib/pdf/load-pdfmake";
import { readSportStats, type SportStatsRead } from "@/lib/stats/fetch";
import {
  DAYS_LOAD_ERROR,
  managerDays,
  managerStatsView,
  PLANNED_DURATION_NOTE,
  type Bar,
  type Figure,
  type ManagerStatsView,
} from "@/lib/stats/manager-view";
import type { PublicStatsCategory } from "@/lib/stats/public-view";
import { organisationStatsSchema, pageViewsSchema, participationStatsSchema } from "@/lib/stats/schemas";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { BarChart } from "./BarChart";
import { HighlightsSection, RankSection, TeamRadar, WorkshopsSection } from "./PublicStats";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; view: ManagerStatsView; sportError: "no_schedule" | "read_error" | null };

const LOAD_ERROR = "Les statistiques ne peuvent pas être chargées pour le moment. Réessayez plus tard.";

type Reply = { data: unknown; error: { message: string } | null };
const failed = (error: unknown): Reply => ({ data: null, error: { message: String(error) } });

/** Lecture réservée au chargé : réponse contrôlée, ou le message d'erreur à montrer. */
function checked<T>(
  name: string,
  res: Reply,
  schema: { safeParse(d: unknown): { success: true; data: T } | { success: false; error: { message: string } } },
): { ok: true; data: T } | { ok: false; message: string } {
  if (res.error) {
    console.error(name, res.error.message);
    return { ok: false, message: res.error.message === "FORBIDDEN" ? tournamentErrorMessage("FORBIDDEN") : LOAD_ERROR };
  }
  const r = schema.safeParse(res.data);
  if (r.success) return { ok: true, data: r.data };
  console.error(`${name} : forme invalide`, r.error.message);
  return { ok: false, message: LOAD_ERROR };
}

/**
 * Onglet « Statistiques » du chargé (spec module 6b § 6.6) : participation complète, sport,
 * organisation et audience, lus et calculés dans le navigateur (limite CPU des Workers) ; bouton
 * « Bilan (PDF) ». Les statistiques sportives indisponibles ne masquent que leur section.
 */
export function ManagerStats({
  tournamentId,
  slug,
  closed,
  categories,
  tournament,
  colors,
}: {
  tournamentId: string;
  slug: string;
  /** Tournoi terminé ou archivé : calcul à `CLOSED_NOW`. */
  closed: boolean;
  /** Catégories du tournoi, dans l'ordre (`sort_order`). */
  categories: PublicStatsCategory[];
  tournament: PdfTournament;
  colors: { primary: string; onPrimary: string };
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Catégories lues par valeur : une nouvelle copie identique ne relance pas les lectures.
  const categoriesRef = useRef(categories);
  const categoriesKey = JSON.stringify(categories);
  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);

  useEffect(() => {
    let live = true;
    (async () => {
      let next: State;
      try {
        const supabase = createBrowserSupabase();
        const rpc = (name: string) =>
          Promise.resolve(supabase.rpc(name, { p_tournament_id: tournamentId })).catch(failed) as Promise<Reply>;
        const [sport, partRes, orgRes, viewsRes] = await Promise.all([
          readSportStats(supabase, slug, { closed }).catch((error: unknown): SportStatsRead => {
            console.error("readSportStats", error);
            return { ok: false, reason: "read_error" };
          }),
          rpc("tournament_participation_stats"),
          rpc("tournament_organisation_stats"),
          rpc("tournament_page_views"),
        ]);
        const participation = checked("tournament_participation_stats", partRes, participationStatsSchema);
        const organisation = checked("tournament_organisation_stats", orgRes, organisationStatsSchema);
        const views = checked("tournament_page_views", viewsRes, pageViewsSchema);
        if (!participation.ok) next = { kind: "error", message: participation.message };
        else if (!organisation.ok) next = { kind: "error", message: organisation.message };
        else if (!views.ok) next = { kind: "error", message: views.message };
        else {
          next = {
            kind: "ready",
            sportError: sport.ok ? null : sport.reason,
            view: managerStatsView({
              participation: participation.data,
              sport: sport.ok ? sport.stats : null,
              podiums: sport.ok ? sport.closure.units : [],
              organisation: organisation.data,
              days: managerDays(sport, organisation.data.events),
              views: views.data,
              categories: categoriesRef.current,
            }),
          };
        }
      } catch (error) {
        console.error("ManagerStats", error);
        next = { kind: "error", message: LOAD_ERROR };
      }
      if (live) setState(next);
    })();
    return () => {
      live = false;
    };
  }, [tournamentId, slug, closed, categoriesKey, attempt]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
        Chargement des statistiques…
      </p>
    );
  }
  if (state.kind === "error") {
    return (
      <div role="alert" className="flex flex-col items-start gap-2 border-2 border-l-8 border-accent bg-background p-4">
        <p>{state.message}</p>
        <Button
          type="button"
          variant="neutral"
          onClick={() => {
            setState({ kind: "loading" });
            setAttempt((n) => n + 1);
          }}
        >
          Réessayer
        </Button>
      </div>
    );
  }

  const { view, sportError } = state;
  async function bilan() {
    const [{ bilanDoc }, pdfMake] = await Promise.all([import("@/lib/pdf/bilan"), loadPdfMake()]).catch(() => {
      throw new ExportError("Le bilan ne peut pas être préparé pour le moment. Réessayez.");
    });
    await downloadPdf(pdfMake, () => bilanDoc(view, { tournament, colors }), pdfFileName("bilan", tournament.name));
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <ExportAction label="Bilan (PDF)" run={bilan} />
      <ParticipationSection p={view.participation} />
      <SportSection sport={view.sport} error={sportError} />
      <OrganisationSection o={view.organisation} />
      <AudienceSection a={view.audience} />
    </div>
  );
}

const section = "panel flex min-w-0 flex-col gap-5 p-5";
const h3 = "font-heading text-2xl leading-none tracking-wide break-words";

function FigureGrid({ title, figures }: { title: string; figures: Figure[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className={h3}>{title}</h3>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {figures.map((f) => (
          <div
            key={f.label}
            className="flex min-w-0 flex-col-reverse gap-1 border-2 border-t-8 border-primary border-t-secondary bg-background px-3 pt-2.5 pb-3"
          >
            <dt className="text-xs font-semibold tracking-wide break-words uppercase">{f.label}</dt>
            <dd className="font-heading text-5xl leading-none tabular-nums">{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Bars({ title, bars, empty }: { title: string; bars: Bar[]; empty: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className={h3}>{title}</h3>
      {bars.length === 0 ? <p className="text-muted">{empty}</p> : <BarChart title={title} bars={bars} />}
    </div>
  );
}

const th = "px-1.5 pt-2.5 pb-1.5 font-heading text-lg leading-none font-normal tracking-wide whitespace-nowrap";
const td = "px-1.5 py-2 font-heading text-xl leading-none tabular-nums whitespace-nowrap text-right";

function ParticipationSection({ p }: { p: ManagerStatsView["participation"] }) {
  return (
    <section aria-labelledby="manager-participation" className={section}>
      <SectionTitle id="manager-participation">Participation</SectionTitle>
      <p className="w-fit border-2 border-primary bg-secondary px-4 pt-2.5 pb-1.5 font-heading text-3xl leading-none tracking-wide text-on-secondary">
        {p.threshold}
      </p>
      <FigureGrid title="Équipes" figures={p.teams} />
      <FigureGrid title="Joueur·ses" figures={p.players} />
      <Bars
        title="Joueur·ses par catégorie"
        bars={p.byCategory.map((c) => ({
          label: `${c.label} (${c.teams} équipe${c.teams > 1 ? "s" : ""})`,
          value: c.players,
        }))}
        empty="Aucune catégorie."
      />
      <p>
        <span className="font-semibold">Âge moyen au premier jour :</span> {p.averageAge}
      </p>
      <Bars title="Âge par année" bars={p.ageByYear} empty="Aucun·e joueur·se." />
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className={h3}>Tranches des catégories et affiliation</h3>
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-sm sm:text-base">
            <caption className="sr-only">Affiliation des joueur·ses par tranche d&apos;âge des catégories</caption>
            <thead>
              <tr className="bg-primary text-on-primary">
                <th scope="col" className={`${th} w-full text-left`}>
                  Tranche
                </th>
                <th scope="col" className={`${th} text-right`}>
                  Total
                </th>
                {p.ageBands[0]?.affiliation.map((a) => (
                  <th key={a.label} scope="col" className={`${th} text-right`}>
                    {a.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.ageBands.map((b) => (
                <tr key={b.label} className="border-b-2 border-primary/15">
                  <th scope="row" className="px-1.5 py-2 text-left font-semibold">
                    {b.label}
                  </th>
                  <td className={td}>{b.total}</td>
                  {b.affiliation.map((a) => (
                    <td key={a.label} className={td}>
                      {a.value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Bars title="Genre" bars={p.gender} empty="Aucun·e joueur·se." />
      <p>
        <span className="font-semibold">Équipes mixtes (au moins une fille et un garçon) :</span> {p.mixedTeams}
      </p>
      <Bars title="Géographie" bars={p.geography} empty="Aucun·e joueur·se." />
      <Bars title="Affiliation" bars={p.affiliation} empty="Aucun·e joueur·se." />
      <Bars title="Communes les plus représentées" bars={p.topCities} empty="Aucune commune." />
      <Bars title="Structures d'origine (équipes)" bars={p.organizations} empty="Aucune structure." />
      <FigureGrid title="Droit à l'image" figures={p.image} />
    </section>
  );
}

function SportSection({
  sport,
  error,
}: {
  sport: ManagerStatsView["sport"];
  error: "no_schedule" | "read_error" | null;
}) {
  return (
    <section aria-labelledby="manager-sport" className={section}>
      <SectionTitle id="manager-sport">Sport</SectionTitle>
      {!sport ? (
        <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
          {error === "no_schedule"
            ? "Aucun planning publié : pas de statistiques sportives."
            : "Les statistiques sportives ne peuvent pas être chargées pour le moment. Réessayez plus tard."}
        </p>
      ) : (
        <>
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className={h3}>Podiums</h3>
            {sport.podiums.length === 0 && <p className="text-muted">Aucune catégorie classée.</p>}
            <div className="grid gap-4 sm:grid-cols-2">
              {sport.podiums.map((u) => (
                <div key={u.unitId} className="flex min-w-0 flex-col gap-1">
                  <h4 className="border-b-4 border-secondary pb-1 font-heading text-2xl leading-none tracking-wide break-words">
                    {u.label}
                  </h4>
                  {!u.complete && <p className="text-sm font-semibold">Résultats incomplets</p>}
                  {u.rows.length === 0 ? (
                    <p className="text-muted">Aucun résultat.</p>
                  ) : (
                    <ol className="flex flex-col gap-1">
                      {u.rows.map((r) => (
                        <li key={`${r.place}-${r.team}`} className="flex gap-2 break-words">
                          <span className="w-20 shrink-0 font-heading text-xl leading-tight">{r.place}</span>
                          <span className="min-w-0 flex-1">{r.team}</span>
                          {r.points && <span className="font-heading text-xl leading-tight tabular-nums">{r.points}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              ))}
            </div>
          </div>
          <TeamRadar view={{ ...sport, participation: null }} level={3} />
          <RankSection view={{ ...sport, participation: null }} level={3} />
          <HighlightsSection view={{ ...sport, participation: null }} level={3} />
          <WorkshopsSection workshops={sport.workshops} level={3} />
        </>
      )}
    </section>
  );
}

function OrganisationSection({ o }: { o: ManagerStatsView["organisation"] }) {
  return (
    <section aria-labelledby="manager-organisation" className={section}>
      <SectionTitle id="manager-organisation">Organisation</SectionTitle>
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className={h3}>Durée des journées</h3>
        {o.days === null ? (
          <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
            {DAYS_LOAD_ERROR}
          </p>
        ) : o.days.length === 0 ? (
          <p className="text-muted">Aucune journée au planning publié.</p>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full border-collapse text-sm sm:text-base">
              <caption className="sr-only">Durée prévue et réelle de chaque journée</caption>
              <thead>
                <tr className="bg-primary text-on-primary">
                  <th scope="col" className={`${th} text-left`}>
                    Journée
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Prévue
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Réelle
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Début – fin
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Écart
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Pauses
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    <abbr title="Retards ajoutés à la main">Retards</abbr>
                  </th>
                </tr>
              </thead>
              <tbody>
                {o.days.map((d) => (
                  <tr key={d.dayIndex} className="border-b-2 border-primary/15">
                    <th scope="row" className="px-1.5 py-2 text-left font-semibold whitespace-nowrap">
                      {d.label}
                    </th>
                    <td className={td}>{d.planned}</td>
                    <td className={td}>{d.actual}</td>
                    <td className={td}>{d.measured ? `${d.start} – ${d.end}` : "—"}</td>
                    <td className={td}>{d.gap}</td>
                    <td className={td}>{d.paused}</td>
                    <td className={td}>{d.manualDelays}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-sm text-muted">{PLANNED_DURATION_NOTE}</p>
        <p>
          <span className="font-semibold">Retard cumulé :</span> {o.cumulatedGap}
        </p>
      </div>
      <FigureGrid title="Saisie" figures={[...o.corrections, { label: "Membres du staff", value: o.staff }]} />
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className={h3}>Rencontres saisies par atelier</h3>
        {o.resultsByWorkshop.length === 0 ? (
          <p className="text-muted">Aucun atelier.</p>
        ) : (
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
            {o.resultsByWorkshop.map((w, i) => (
              <div key={`${w.label}-${i}`} className="contents">
                <dt className="border-b-2 border-primary/15 py-1 break-words">{w.label}</dt>
                <dd className="border-b-2 border-primary/15 py-1 text-right font-heading text-xl leading-tight tabular-nums">{w.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

function AudienceSection({ a }: { a: ManagerStatsView["audience"] }) {
  return (
    <section aria-labelledby="manager-audience" className={section}>
      <SectionTitle id="manager-audience">Audience</SectionTitle>
      <p>
        <span className="font-semibold">Consultations des pages publiques :</span>{" "}
        <span className="font-heading text-3xl leading-none tabular-nums">{a.total.toLocaleString("fr-FR")}</span>
      </p>
      <Bars title="Consultations par jour" bars={a.days} empty="Aucune consultation." />
    </section>
  );
}

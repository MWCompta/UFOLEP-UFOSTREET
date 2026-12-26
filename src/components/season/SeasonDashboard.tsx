"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ExportAction } from "@/components/closure/ExportButtons";
import { BarChart } from "@/components/stats/BarChart";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { RefreshError } from "./RefreshError";
import { loadExcelBrand } from "@/lib/excel/brand";
import { downloadWorkbook } from "@/lib/registration/load-exceljs";
import { canOpenStats, readErrorMessage } from "@/lib/season/access";
import { seasonFileName, seasonWorkbook } from "@/lib/season/excel";
import { seasonStatsSchema } from "@/lib/season/schemas";
import { LOYALTY_LIMIT, ROWS_NOTE, seasonView, type Bar, type Figure, type SeasonView } from "@/lib/season/view";
import type { ActionFailure } from "@/lib/results/save";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { DuplicatePairs } from "./DuplicatePairs";

type PairAction = (a: string, b: string) => Promise<{ ok: true } | ActionFailure>;

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  /** `refreshError` : relecture en erreur après une décision ; les derniers chiffres restent affichés. */
  | { kind: "ready"; view: SeasonView; refreshError?: string };

export const SEASON_LOAD_ERROR =
  "Les chiffres de la saison ne peuvent pas être chargés pour le moment. Réessayez plus tard.";

/**
 * Tableau de bord de saison (spec module 6c § 6.3) : `season_stats` lu dans le navigateur, mis en
 * forme par `seasonView` ; export Excel ; section « Personnes en double possible ». Une décision
 * « même personne » relit les totaux (fidélisation).
 */
export function SeasonDashboard({
  seasonId,
  committeeId,
  seasonLabel,
  scopeLabel,
  statsTournamentIds,
  decidePersonPair,
  undoPersonPair,
}: {
  seasonId: string;
  /** null : vue nationale (architecte). */
  committeeId: string | null;
  seasonLabel: string;
  scopeLabel: string;
  /** Tournois dont l'onglet Statistiques est ouvert à l'utilisateur ; null : tous (architecte). */
  statsTournamentIds: string[] | null;
  decidePersonPair: (a: string, b: string, same: boolean) => Promise<{ ok: true } | ActionFailure>;
  undoPersonPair: PairAction;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      let next: State;
      try {
        const { data, error } = await createBrowserSupabase().rpc("season_stats", {
          p_season_id: seasonId,
          p_committee_id: committeeId,
        });
        if (error) {
          console.error("season_stats", error.message);
          next = { kind: "error", message: readErrorMessage(error, SEASON_LOAD_ERROR) };
        } else {
          const parsed = seasonStatsSchema.safeParse(data);
          if (!parsed.success) console.error("season_stats : forme invalide", parsed.error.message);
          next = parsed.success
            ? { kind: "ready", view: seasonView(parsed.data) }
            : { kind: "error", message: SEASON_LOAD_ERROR };
        }
      } catch (error) {
        console.error("season_stats", error);
        next = { kind: "error", message: SEASON_LOAD_ERROR };
      }
      // Relecture en erreur (après une décision) : les derniers chiffres restent, avec l'erreur.
      if (live)
        setState((prev) =>
          next.kind === "error" && prev.kind === "ready" ? { ...prev, refreshError: next.message } : next,
        );
    })();
    return () => {
      live = false;
    };
  }, [seasonId, committeeId, attempt]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
        Chargement des chiffres de la saison…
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

  const { view } = state;
  if (view.empty) return <p className={NOTICE.info}>{view.empty}</p>;

  async function exportExcel() {
    // Vue de saison : aucun logo de structure.
    const brand = await loadExcelBrand(window.location.origin);
    const wb = await seasonWorkbook(view, { season: seasonLabel, scope: scopeLabel }, brand);
    await downloadWorkbook(wb, seasonFileName(seasonLabel, scopeLabel));
  }

  return (
    <div className="flex min-w-0 flex-col gap-7">
      {state.refreshError && (
        <RefreshError
          message={`${state.refreshError} Les chiffres affichés peuvent ne pas tenir compte de la dernière décision.`}
          onRetry={() => {
            setState((prev) => (prev.kind === "ready" ? { ...prev, refreshError: undefined } : prev));
            setAttempt((n) => n + 1);
          }}
        />
      )}
      <ExportAction label="Exporter (Excel)" run={exportExcel} />
      <section aria-labelledby="saison-totaux" className={section}>
        <SectionTitle id="saison-totaux">Totaux de la saison</SectionTitle>
        {view.noCounted && <p className="text-muted">{view.noCounted}</p>}
        <FigureGrid title="Tournois" figures={view.tournaments} />
        <FigureGrid title="Équipes" figures={view.teams} />
        <FigureGrid title="Joueur·ses" figures={[...view.players, { label: "Âge moyen", value: view.averageAge }]} />
        <Bars title="Âges" bars={view.ageByYear} />
        <Bars title="Filles et garçons" bars={view.gender} />
        <Bars title="Affiliations" bars={view.affiliation} />
        {view.ageBands.map((b) => (
          <Bars
            key={b.label}
            title={`Affiliations des ${b.label} (${b.total.toLocaleString("fr-FR")})`}
            bars={b.affiliation}
          />
        ))}
      </section>

      <section aria-labelledby="saison-fidelisation" className={section}>
        <SectionTitle id="saison-fidelisation">Fidélisation</SectionTitle>
        <p className="text-sm">
          Une personne est reconnue d&apos;un tournoi à l&apos;autre par son nom, son prénom et sa date de naissance ;
          seules les équipes présentes comptent.
        </p>
        <Figures figures={view.loyalty} />
        <p className={NOTICE.info}>{LOYALTY_LIMIT}</p>
      </section>

      <section aria-labelledby="saison-tournois" className={section}>
        <SectionTitle id="saison-tournois">Tournois</SectionTitle>
        <TournamentTable view={view} national={committeeId === null} statsTournamentIds={statsTournamentIds} />
      </section>

      <section aria-labelledby="saison-communes" className={section}>
        <SectionTitle id="saison-communes">Communes</SectionTitle>
        {view.cities.length === 0 ? (
          <p className="text-muted">Aucune commune pour le moment.</p>
        ) : (
          <div className="max-h-96 overflow-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Participant·es par commune</caption>
              <thead>
                <tr className="sticky top-0 bg-primary text-on-primary">
                  <th scope="col" className={th}>
                    Commune
                  </th>
                  <th scope="col" className={`${th} text-right`}>
                    Participant·es
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.cities.map((c) => (
                  <tr key={`${c.postalCode}|${c.city}`}>
                    <th scope="row" className={`${td} font-normal break-words`}>
                      {c.city} ({c.postalCode})
                    </th>
                    <td className={`${td} text-right tabular-nums`}>{c.players.toLocaleString("fr-FR")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <DuplicatePairs
        seasonId={seasonId}
        committeeId={committeeId}
        decidePersonPair={decidePersonPair}
        undoPersonPair={undoPersonPair}
        onChanged={() => setAttempt((n) => n + 1)}
      />
    </div>
  );
}

/** Bloc de section : carte blanche (même habillage que l'onglet Statistiques du tournoi). */
const section = "panel flex min-w-0 flex-col gap-5 p-5";
const h3 = "font-heading text-2xl leading-none tracking-wide break-words";
const th = "px-2 pt-2.5 pb-1.5 font-heading text-lg leading-none font-normal tracking-wide";
const td = "border-b-2 border-primary/15 px-2 py-2 align-top";

function Figures({ figures }: { figures: Figure[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {figures.map((f) => (
        <div
          key={f.label}
          className="flex min-w-0 flex-col-reverse justify-end gap-1 border-2 border-t-8 border-primary border-t-secondary bg-background px-3 pt-2.5 pb-3"
        >
          <dt className="text-xs font-semibold tracking-wide break-words uppercase">{f.label}</dt>
          <dd className="font-heading text-4xl leading-none break-words tabular-nums sm:text-5xl">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function FigureGrid({ title, figures }: { title: string; figures: Figure[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className={h3}>{title}</h3>
      <Figures figures={figures} />
    </div>
  );
}

function Bars({ title, bars }: { title: string; bars: Bar[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className={h3}>{title}</h3>
      <BarChart title={title} bars={bars} />
    </div>
  );
}

function TournamentTable({
  view,
  national,
  statsTournamentIds,
}: {
  view: SeasonView;
  national: boolean;
  statsTournamentIds: string[] | null;
}) {
  const headers = [
    "Tournoi",
    ...(national ? ["Comité"] : []),
    "Date",
    "Statut",
    "Qualifiant national",
    "Équipes*",
    "Participant·es*",
    "Taux de présence",
    "Part de filles",
    "Licences + UFOPASS",
    "Part déjà venu·es",
  ];
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">Comparaison des tournois de la saison</caption>
          <thead>
            <tr className="bg-primary text-on-primary">
              {headers.map((h) => (
                <th key={h} scope="col" className={th}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.rows.map((r) => (
              <tr key={r.tournamentId}>
                <th scope="row" className={`${td} min-w-40 font-normal`}>
                  {canOpenStats(statsTournamentIds, r.tournamentId) ? (
                    <Link href={`/espace/tournois/${r.tournamentId}/statistiques`} className="font-semibold underline">
                      {r.name}
                    </Link>
                  ) : (
                    r.name
                  )}
                </th>
                {national && <td className={td}>{r.committee}</td>}
                <td className={`${td} whitespace-nowrap`}>{r.date}</td>
                <td className={td}>
                  {r.status}
                  {r.phase && (
                    <span className="ml-1 inline-block border-2 border-primary bg-secondary px-1.5 pt-0.5 font-heading text-sm leading-none text-on-secondary">
                      {r.phase}
                    </span>
                  )}
                </td>
                <td className={td}>{r.nationalQualifier}</td>
                <td className={`${td} tabular-nums`}>{r.teams.toLocaleString("fr-FR")}</td>
                <td className={`${td} tabular-nums`}>{r.participants.toLocaleString("fr-FR")}</td>
                <td className={`${td} tabular-nums`}>{r.presenceRate}</td>
                <td className={`${td} tabular-nums`}>{r.girlsShare}</td>
                <td className={`${td} whitespace-nowrap tabular-nums`}>{r.licencesUfopass}</td>
                <td className={`${td} tabular-nums`}>{r.returningShare}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">* {ROWS_NOTE}</p>
    </>
  );
}

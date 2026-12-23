"use client";

import { useState } from "react";
import { z } from "zod";
import { PdfButton } from "@/components/pdf/PdfButton";
import { Button } from "@/components/ui/Button";
import type { FinalsFormat } from "@/domain/tournament/finals";
import {
  downloadWorkbook,
  PARTICIPANT_SELECT,
  PARTICIPATING_STATUSES,
  participantsWorkbook,
  resultsWorkbook,
  toParticipantTeams,
} from "@/lib/closure/excel";
import { fetchClosure } from "@/lib/closure/fetch";
import { publicResultsView } from "@/lib/closure/public-view";
import type { Closure } from "@/lib/closure/results";
import { pdfFileName, type PdfTournament } from "@/lib/pdf/common";
import { createBrowserSupabase } from "@/lib/supabase/browser";

const PERSONAL_DATA_WARNING =
  "Ce fichier contient des données personnelles de mineur·es : ne le transmettez qu'aux personnes qui en ont besoin.";

const qualifiedSchema = z.array(z.object({ categoryId: z.string(), teamName: z.string() }));

type Props = {
  tournamentId: string;
  slug: string;
  finalsFormat: FinalsFormat;
  tournament: PdfTournament;
  /** Catégories du tournoi, dans l'ordre. */
  categories: { id: string; label: string }[];
  colors: { primary: string; onPrimary: string };
};

/** Erreur affichée telle quelle par le bouton. */
class ExportError extends Error {}

/** Résultats de clôture lus et calculés dans le navigateur (limite CPU des Workers). */
async function closureOf(slug: string, finalsFormat: FinalsFormat): Promise<Closure> {
  const fetched = await fetchClosure(createBrowserSupabase(), slug, finalsFormat);
  if (fetched.ok) return fetched.closure;
  throw new ExportError(
    fetched.reason === "no_schedule"
      ? "Aucun planning publié : aucun résultat à exporter."
      : "Les résultats ne peuvent pas être lus pour le moment. Réessayez.",
  );
}

/**
 * Exports de l'onglet « Résultats » (spec module 6a § 5.2) : fichiers fabriqués dans le navigateur au
 * clic (exceljs, pdfmake chargés à ce moment-là). L'export Participants, qui contient des données de
 * mineur·es, demande une confirmation.
 */
export function ExportButtons({ tournamentId, slug, finalsFormat, tournament, categories, colors }: Props) {
  async function results() {
    const closure = await closureOf(slug, finalsFormat);
    await downloadWorkbook(await resultsWorkbook(closure), `resultats-${slug}.xlsx`);
  }

  async function participants() {
    const { data, error } = await createBrowserSupabase()
      .from("teams")
      .select(PARTICIPANT_SELECT)
      .eq("tournament_id", tournamentId)
      .in("status", [...PARTICIPATING_STATUSES])
      .order("number", { nullsFirst: false })
      .order("name")
      .order("last_name", { referencedTable: "players" })
      .order("first_name", { referencedTable: "players" });
    if (error) console.error("teams", error.message);
    const teams = error ? null : toParticipantTeams(data, categories);
    if (!teams) throw new ExportError("Les équipes ne peuvent pas être lues pour le moment. Réessayez.");
    await downloadWorkbook(await participantsWorkbook(teams), `participants-${slug}.xlsx`);
  }

  async function palmares() {
    const supabase = createBrowserSupabase();
    const [closure, qualRes, { palmaresDoc }] = await Promise.all([
      closureOf(slug, finalsFormat),
      supabase.rpc("public_national_qualifications", { p_slug: slug }),
      import("@/lib/pdf/palmares"),
    ]);
    const qualified = qualifiedSchema.safeParse(qualRes.data);
    if (qualRes.error || !qualified.success) {
      console.error("public_national_qualifications", qualRes.error?.message ?? "forme invalide");
      throw new ExportError("Les qualifiées ne peuvent pas être lues pour le moment. Réessayez.");
    }
    const view = publicResultsView(closure, qualified.data, categories);
    return palmaresDoc(closure, view.qualified, { tournament, colors, categories });
  }

  return (
    <section aria-labelledby="exports" className="flex min-w-0 flex-col gap-3">
      <h2 id="exports" className="font-heading text-2xl">
        Exports
      </h2>
      <div className="flex flex-col gap-3">
        <ExportAction label="Résultats (Excel)" run={results} />
        <ExportAction label="Participants (Excel)" run={participants} warning={PERSONAL_DATA_WARNING} />
        <PdfButton label="Palmarès (PDF)" fileName={pdfFileName("palmares", tournament.name)} build={palmares} />
      </div>
    </section>
  );
}

/** Bouton d'export ; avec `warning`, un panneau à confirmer avant le téléchargement. */
function ExportAction({ label, run, warning }: { label: string; run: () => Promise<void>; warning?: string }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function go() {
    setConfirming(false);
    setBusy(true);
    setFailure(null);
    try {
      await run();
    } catch (e) {
      console.error(label, e);
      setFailure(e instanceof ExportError ? e.message : "Le fichier n'a pas pu être préparé. Réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {confirming ? (
        <div role="group" aria-label={label} className="flex flex-col gap-2 rounded border border-primary bg-surface p-3">
          <p role="alert" className="text-sm font-semibold">
            {warning}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={go}>
              Télécharger
            </Button>
            <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          className="w-fit"
          disabled={busy}
          aria-busy={busy}
          onClick={() => (warning ? setConfirming(true) : go())}
        >
          {busy ? "Préparation…" : label}
        </Button>
      )}
      {failure && (
        <p role="alert" className="text-sm">
          {failure}
        </p>
      )}
    </div>
  );
}

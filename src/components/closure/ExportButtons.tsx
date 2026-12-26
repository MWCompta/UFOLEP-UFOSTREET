"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";
import type { FinalsFormat } from "@/domain/tournament/finals";
import { ExportError, exportFailureMessage } from "@/lib/closure/export-error";
import {
  PARTICIPANT_SELECT,
  PARTICIPATING_STATUSES,
  participantsWorkbook,
  resultsWorkbook,
  toParticipantTeams,
} from "@/lib/closure/excel";
import { fetchClosure } from "@/lib/closure/fetch";
import { publicResultsView } from "@/lib/closure/public-view";
import type { Closure } from "@/lib/closure/results";
import { loadExcelBrand } from "@/lib/excel/brand";
import { pdfFileName, type PdfTournament } from "@/lib/pdf/common";
import { downloadPdf } from "@/lib/pdf/download";
import { loadPdfMake } from "@/lib/pdf/load-pdfmake";
import { downloadWorkbook } from "@/lib/registration/load-exceljs";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { NOTICE } from "@/components/ui/Notice";

export const PERSONAL_DATA_WARNING =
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

/** Résultats de clôture lus et calculés dans le navigateur (limite CPU des Workers). */
async function closureOf(slug: string, finalsFormat: FinalsFormat): Promise<Closure> {
  const fetched = await fetchClosure(createBrowserSupabase(), slug, finalsFormat, { closed: true });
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
  const excelBrand = () => loadExcelBrand(window.location.origin, tournament.structureLogoUrl);

  async function results() {
    const closure = await closureOf(slug, finalsFormat);
    await downloadWorkbook(await resultsWorkbook(closure, { categories }, await excelBrand()), `resultats-${slug}.xlsx`);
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
    await downloadWorkbook(await participantsWorkbook(teams, undefined, await excelBrand()), `participants-${slug}.xlsx`);
  }

  async function palmares() {
    const supabase = createBrowserSupabase();
    const [closure, qualRes, { palmaresDoc }, pdfMake] = await Promise.all([
      closureOf(slug, finalsFormat),
      supabase.rpc("public_national_qualifications", { p_slug: slug }),
      import("@/lib/pdf/palmares"),
      loadPdfMake(),
    ]);
    const qualified = qualifiedSchema.safeParse(qualRes.data);
    if (qualRes.error || !qualified.success) {
      console.error("public_national_qualifications", qualRes.error?.message ?? "forme invalide");
      throw new ExportError("Les qualifiées ne peuvent pas être lues pour le moment. Réessayez.");
    }
    const view = publicResultsView(closure, qualified.data, categories);
    await downloadPdf(
      pdfMake,
      () => palmaresDoc(closure, view.qualified, { tournament, colors, categories }),
      pdfFileName("palmares", tournament.name),
    );
  }

  return (
    <section aria-labelledby="exports" className="panel flex min-w-0 flex-col gap-4 p-5">
      <SectionTitle id="exports">Exports</SectionTitle>
      <div className="flex flex-wrap items-start gap-3">
        <ExportAction label="Résultats (Excel)" run={results} />
        <ExportAction label="Participants (Excel)" run={participants} warning={PERSONAL_DATA_WARNING} />
        <ExportAction label="Palmarès (PDF)" run={palmares} />
      </div>
    </section>
  );
}

/** Bouton d'export ; avec `warning`, un panneau à confirmer avant le téléchargement. */
export function ExportAction({ label, run, warning }: { label: string; run: () => Promise<void>; warning?: string }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const confirm = useRef<HTMLButtonElement>(null);
  /** Panneau de confirmation refermé : le focus revient au bouton dès qu'il est de nouveau actif. */
  const returnFocus = useRef(false);

  useEffect(() => {
    if (confirming) confirm.current?.focus();
    else if (returnFocus.current && !busy) {
      returnFocus.current = false;
      trigger.current?.focus();
    }
  }, [confirming, busy]);

  function closePanel() {
    returnFocus.current = true;
    setConfirming(false);
  }

  async function go() {
    if (confirming) closePanel();
    setBusy(true);
    setFailure(null);
    try {
      await run();
    } catch (e) {
      console.error(label, e);
      setFailure(exportFailureMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {confirming ? (
        <div
          role="group"
          aria-label={label}
          className="flex flex-col gap-2 border-2 border-l-8 border-primary border-l-accent bg-background p-3"
        >
          <p role="alert" className="text-sm font-semibold">
            {warning}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button ref={confirm} type="button" onClick={go}>
              Télécharger
            </Button>
            <Button type="button" variant="neutral" onClick={closePanel}>
              Annuler
            </Button>
          </div>
        </div>
      ) : (
        <Button
          ref={trigger}
          type="button"
          variant="neutral"
          className="w-fit"
          disabled={busy}
          aria-busy={busy}
          onClick={() => (warning ? setConfirming(true) : go())}
        >
          {busy ? "Préparation…" : label}
        </Button>
      )}
      {failure && (
        <p role="alert" className={`${NOTICE.inline} text-sm`}>
          {failure}
        </p>
      )}
    </div>
  );
}

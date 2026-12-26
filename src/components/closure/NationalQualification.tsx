"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { cancelQualification, confirmQualification } from "@/app/(tournoi)/espace/tournois/[id]/resultats/actions";
import { ExportAction, PERSONAL_DATA_WARNING } from "@/components/closure/ExportButtons";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import type { FinalsFormat } from "@/domain/tournament/finals";
import { qualifiedWorkbook } from "@/lib/closure/excel";
import { ExportError } from "@/lib/closure/export-error";
import { fetchClosure } from "@/lib/closure/fetch";
import {
  DRIFT_WARNING,
  PROPOSAL_UNAVAILABLE,
  proposalNote,
  QUALIFIED_SELECT,
  qualificationRows,
  savedDecisionRows,
  tipoWarning,
  toQualifiedRows,
  type QualificationDecision,
  type QualificationRow,
  type QualificationTeam,
} from "@/lib/closure/qualification";
import type { NationalProposal } from "@/lib/closure/results";
import { loadExcelBrand } from "@/lib/excel/brand";
import { downloadWorkbook } from "@/lib/registration/load-exceljs";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { NOTICE } from "@/components/ui/Notice";

type Category = { id: string; label: string };

type Props = {
  tournamentId: string;
  slug: string;
  finalsFormat: FinalsFormat;
  /** Catégories du tournoi, dans l'ordre. */
  categories: Category[];
  /** Logo de la structure organisatrice (export Excel). */
  structureLogoUrl?: string | null;
  /** Décisions enregistrées (`national_qualifications`). */
  decisions: QualificationDecision[];
  /** Équipes ayant pris part au tournoi. */
  teams: QualificationTeam[];
  /** Tournoi archivé : lecture seule. */
  archived: boolean;
  /** Change après chaque correction de score de l'onglet : les propositions sont recalculées. */
  version?: number;
};

/** null : calcul en cours ; `no_schedule` : aucun planning publié ; `error` : résultats illisibles. */
type Proposals = NationalProposal[] | "no_schedule" | "error" | null;

/**
 * Qualification nationale (spec module 6a § 5.3) : par catégorie, l'équipe proposée (calculée dans le
 * navigateur, limite CPU des Workers), sa confirmation ou la désignation d'une autre équipe avec motif,
 * l'annulation ; export des qualifiées. Tournoi archivé : lecture seule (l'export reste possible).
 */
export function NationalQualification({
  tournamentId,
  slug,
  finalsFormat,
  categories,
  structureLogoUrl,
  decisions,
  teams,
  archived,
  version = 0,
}: Props) {
  const [proposals, setProposals] = useState<Proposals>(null);
  /** Recalcul en cours (après une correction) : les propositions précédentes restent affichées. */
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    const current = ++request.current;
    // Propositions déjà calculées : gardées pendant le recalcul (lignes et focus stables).
    setProposals((prev) => (Array.isArray(prev) || prev === "no_schedule" ? prev : null));
    setRefreshing(true);
    let next: Proposals;
    try {
      const fetched = await fetchClosure(createBrowserSupabase(), slug, finalsFormat, { closed: true });
      next = fetched.ok ? fetched.closure.proposals : fetched.reason === "no_schedule" ? "no_schedule" : "error";
    } catch (error) {
      console.error("fetchClosure", error);
      next = "error";
    }
    if (request.current === current) {
      setProposals(next);
      setRefreshing(false);
    }
  }, [slug, finalsFormat]);

  useEffect(() => {
    // Lecture au montage (navigateur) : l'état est mis à jour à la réponse.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, version]);

  async function exportQualified() {
    const ids = decisions.map((d) => d.teamId);
    if (ids.length === 0) throw new ExportError("Aucune équipe qualifiée confirmée : rien à exporter.");
    const { data, error } = await createBrowserSupabase()
      .from("teams")
      .select(QUALIFIED_SELECT)
      .eq("tournament_id", tournamentId)
      .in("id", ids)
      .order("name")
      .order("last_name", { referencedTable: "players" })
      .order("first_name", { referencedTable: "players" });
    if (error) console.error("teams", error.message);
    const rows = error ? null : toQualifiedRows(data, categories);
    if (!rows) throw new ExportError("Les qualifiées ne peuvent pas être lues pour le moment. Réessayez.");
    await downloadWorkbook(await qualifiedWorkbook(rows, undefined, await loadExcelBrand(window.location.origin, structureLogoUrl)), `qualifiees-${slug}.xlsx`);
  }

  const labels = new Map(categories.map((c) => [c.id, c.label]));
  const names = new Map(teams.map((t) => [t.id, t.name]));
  // Aucun planning publié : aucun résultat, aucune équipe proposée.
  const known: NationalProposal[] | null =
    proposals === "no_schedule"
      ? categories.map((c) => ({ categoryId: c.id, teamId: null, why: "incomplete" }))
      : Array.isArray(proposals)
        ? proposals
        : null;
  // Propositions en calcul ou illisibles : décisions enregistrées seules, toujours annulables.
  const rows = known
    ? qualificationRows(known, decisions, teams)
    : savedDecisionRows(
        decisions,
        categories.map((c) => c.id),
        teams,
      );

  return (
    <section aria-labelledby="qualification" className="panel flex min-w-0 flex-col gap-4 p-5">
      <SectionTitle id="qualification">Qualification nationale</SectionTitle>
      <p className="text-sm">
        Une équipe qualifiée par catégorie : confirmez la proposition ou désignez une autre équipe avec un motif.
      </p>

      {(proposals === null || refreshing) && (
        <p role="status" className="text-sm">
          {proposals === null ? "Chargement…" : "Mise à jour des propositions…"}
        </p>
      )}
      {proposals === "error" && (
        <div role="alert" className="flex flex-col gap-2 border-2 border-l-8 border-accent bg-background p-3">
          <p>Les propositions ne peuvent pas être calculées pour le moment.</p>
          <Button type="button" variant="neutral" className="w-fit" onClick={() => void load()}>
            Réessayer
          </Button>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="flex min-w-0 flex-col gap-3">
          {rows.map((row) => (
            <CategoryQualification
              key={row.categoryId}
              tournamentId={tournamentId}
              row={row}
              label={labels.get(row.categoryId) ?? "Catégorie"}
              names={names}
              candidates={teams.filter((t) => t.categoryId === row.categoryId && t.id !== row.proposed)}
              archived={archived}
              unavailable={known === null}
            />
          ))}
        </ul>
      )}

      <ExportAction label="Exporter la liste des qualifiées" run={exportQualified} warning={PERSONAL_DATA_WARNING} />
    </section>
  );
}

function CategoryQualification({
  tournamentId,
  row,
  label,
  names,
  candidates,
  archived,
  unavailable,
}: {
  tournamentId: string;
  row: QualificationRow;
  label: string;
  names: Map<string, string>;
  /** Équipes de la catégorie ayant pris part, hors équipe proposée. */
  candidates: QualificationTeam[];
  archived: boolean;
  /** Propositions en calcul ou illisibles : décision affichée et annulable seulement. */
  unavailable: boolean;
}) {
  const [designating, setDesignating] = useState(false);
  const [teamId, setTeamId] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const select = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  /**
   * Focus à rendre une fois l'envoi terminé (boutons de nouveau actifs, décision relue) : le bouton
   * « Désigner… » après le formulaire, sinon le premier bouton de la catégorie, sinon son état.
   */
  const refocus = useRef<"trigger" | "row" | null>(null);
  const id = useId();

  useEffect(() => {
    if (designating) {
      select.current?.focus();
      return;
    }
    if (pending || refocus.current === null) return;
    const preferred = refocus.current === "trigger" ? trigger.current : null;
    refocus.current = null;
    (
      preferred ??
      actions.current?.querySelector<HTMLButtonElement>("button:not(:disabled)") ??
      status.current
    )?.focus();
  }, [designating, pending, row]);

  const { decision, proposed } = row;
  const teamName = (tid: string) => names.get(tid) ?? "Équipe inconnue";
  const confirmed = decision !== null && !decision.designated && decision.teamId === proposed;
  // Avertissement seulement : la confirmation reste possible (TIPO valable en étape départementale).
  const tipo = tipoWarning(row.tipoPlayers);

  function run(action: () => Promise<{ ok: true } | { ok: false; message: string }>, after?: () => void) {
    setMessage(null);
    startTransition(async () => {
      const r = await action();
      if (!r.ok) setMessage(r.message);
      else {
        refocus.current = "row";
        after?.();
      }
    });
  }

  function designate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!teamId) return setMessage("Choisissez l'équipe désignée.");
    if (!reason.trim()) return setMessage(tournamentErrorMessage("QUALIFICATION_REASON_REQUIRED"));
    run(
      () => confirmQualification(tournamentId, row.categoryId, teamId, true, reason),
      () => {
        refocus.current = "trigger";
        setDesignating(false);
        setTeamId("");
        setReason("");
      },
    );
  }

  return (
    <li className="flex min-w-0 flex-col gap-2 border-2 border-l-8 border-primary border-l-secondary bg-background p-4">
      <h3 className="font-heading text-2xl leading-none tracking-wide break-words">{label}</h3>
      <p className="break-words text-sm">
        {unavailable ? (
          PROPOSAL_UNAVAILABLE
        ) : proposed ? (
          <>
            Équipe proposée : <strong>{teamName(proposed)}</strong>
          </>
        ) : (
          proposalNote(row.why)
        )}
      </p>
      <p ref={status} tabIndex={-1} className="break-words text-sm">
        {decision ? (
          <>
            Qualifiée : <strong>{teamName(decision.teamId)}</strong>{" "}
            {decision.designated ? "(désignée)" : "(proposition confirmée)"}
          </>
        ) : (
          "Aucune équipe confirmée."
        )}
      </p>
      {decision?.designated && decision.reason && <p className="break-words text-sm">Motif : {decision.reason}</p>}
      {row.drift && <p className="border-2 border-accent p-2 text-sm font-semibold">{DRIFT_WARNING}</p>}
      {tipo && <p className="border-2 border-dashed border-primary p-2 text-sm break-words">{tipo}</p>}

      {!archived && !designating && (
        <div ref={actions} className="flex flex-wrap gap-2">
          {proposed && !confirmed && (
            <Button
              type="button"
              disabled={pending}
              onClick={() => run(() => confirmQualification(tournamentId, row.categoryId, proposed, false))}
            >
              Confirmer
            </Button>
          )}
          {!unavailable && candidates.length > 0 && (
            <Button
              ref={trigger}
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => setDesignating(true)}
            >
              {proposed ? "Désigner une autre équipe" : "Désigner une équipe"}
            </Button>
          )}
          {decision && (
            <Button
              type="button"
              variant="danger"
              disabled={pending}
              onClick={() => run(() => cancelQualification(tournamentId, row.categoryId))}
            >
              Annuler la confirmation
            </Button>
          )}
        </div>
      )}

      {!archived && designating && (
        <form
          onSubmit={designate}
          aria-label={`Désigner l'équipe qualifiée : ${label}`}
          className="flex min-w-0 flex-col gap-2"
        >
          <label htmlFor={`${id}-team`} className="font-heading text-lg leading-tight tracking-wide">
            Équipe désignée
          </label>
          <select
            ref={select}
            id={`${id}-team`}
            value={teamId}
            onChange={(e) => setTeamId(e.target.value)}
            required
            className={`${inputClass} min-w-0`}
          >
            <option value="">Choisir une équipe</option>
            {candidates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.status === "forfeit" ? `${t.name} (forfait)` : t.name}
              </option>
            ))}
          </select>
          <label htmlFor={`${id}-reason`} className="font-heading text-lg leading-tight tracking-wide">
            Motif (obligatoire)
          </label>
          <textarea
            id={`${id}-reason`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            maxLength={500}
            rows={2}
            className={`${inputClass} min-w-0`}
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending} aria-busy={pending}>
              Désigner
            </Button>
            <Button
              type="button"
              variant="neutral"
              disabled={pending}
              onClick={() => {
                setMessage(null);
                refocus.current = "trigger";
                setDesignating(false);
              }}
            >
              Annuler
            </Button>
          </div>
        </form>
      )}

      {message && (
        <p role="alert" className={`${NOTICE.inline} text-sm`}>
          {message}
        </p>
      )}
    </li>
  );
}

"use client";

import { useId, useMemo, useState } from "react";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { Button } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import type { Conflict } from "@/domain/schedule/conflicts";
import type { PlayGroup } from "@/domain/schedule/groups";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import {
  clickGrid,
  conflictMarks,
  gridRows,
  matchAt,
  playTeam,
  restingTeams,
  restTeam,
  type GridContext,
  type GridSelection,
  type GridStep,
  type GridTarget,
  type MarkLevel,
} from "@/lib/schedule/grid";
import { timelineEntryTitle } from "@/lib/schedule/labels";
import { groupByCategory, groupNames } from "@/lib/tournaments/play-groups";
import { formatDay, hhmm } from "./TimelineEditor";

const LEVEL_TEXT: Record<MarkLevel, string> = { blocking: "bloquant", warning: "attention" };
const LEVEL_BORDER: Record<MarkLevel, string> = {
  blocking: "border-2 border-accent",
  warning: "border-2 border-dashed border-primary",
};
const LEVEL_BADGE: Record<MarkLevel, string> = {
  blocking: "bg-accent text-white",
  warning: "bg-secondary text-on-secondary",
};

const cellId = (prefix: string, round: number, workshopId: string) => `${prefix}-case-${round}-${workshopId}`;
const teamId = (prefix: string, round: number, id: string) => `${prefix}-equipe-${round}-${id}`;
const roundId = (prefix: string, round: number) => `${prefix}-tour-${round}`;

/**
 * Grille d'ajustement tours × ateliers. Un clic sur une équipe puis sur une
 * autre du même tour les échange ; un clic sur une rencontre puis sur une
 * case du même tour la déplace (ou l'échange). Les conflits sont signalés par
 * une bordure et un texte, et listés sous la grille.
 */
export function RotationGrid({
  draft,
  teams,
  allTeams,
  workshops,
  categories,
  groups = [],
  conflicts,
  canUndo,
  canRedo,
  onEdit,
  onUndo,
  onRedo,
  frozenBefore,
}: {
  draft: ScheduleDraft;
  /** Équipes planifiables. */
  teams: TeamRef[];
  allTeams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  /** Groupes fusionnés (une catégorie absente forme un groupe seul de même identifiant). */
  groups?: PlayGroup[];
  conflicts: Conflict[];
  canUndo: boolean;
  canRedo: boolean;
  onEdit: (next: ScheduleDraft) => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Suite du planning : les tours avant celui-ci ont commencé et ne se modifient pas. */
  frozenBefore?: number;
}) {
  const prefix = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const [selection, setSelection] = useState<GridSelection>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string>("");

  const ctx: GridContext = useMemo(() => ({ teams, workshops, allTeams }), [teams, workshops, allTeams]);
  const rows = useMemo(() => gridRows(draft), [draft]);
  const marks = useMemo(() => conflictMarks(conflicts), [conflicts]);
  const teamById = useMemo(() => new Map([...allTeams, ...teams].map((t) => [t.id, t])), [allTeams, teams]);
  // Nom du groupe d'une rencontre : la catégorie, ou « Mixte + Féminine » pour un groupe fusionné.
  const groupLabel = useMemo(() => groupNames(categories, groups), [categories, groups]);
  const groupOfCategory = useMemo(() => groupByCategory(groups), [groups]);
  // Badge de catégorie : seulement pour une équipe d'un groupe fusionné.
  const categoryTag = useMemo(() => {
    const merged = new Set(groups.filter((g) => g.categoryIds.length > 1).flatMap((g) => g.categoryIds));
    return new Map(
      categories.flatMap((c, colorIndex) =>
        merged.has(c.id) ? [[c.id, { label: c.label, colorIndex }] as const] : [],
      ),
    );
  }, [categories, groups]);
  const workshopLabel = useMemo(() => new Map(workshops.map((w) => [w.id, w.label])), [workshops]);

  // Ateliers en rotation, plus tout atelier encore utilisé en rotation (pour voir et corriger l'erreur).
  const columns = useMemo(() => {
    const used = new Set(draft.matches.filter((m) => m.phase === "rotation").map((m) => m.workshopId));
    const cols = workshops.filter((w) => w.inRotation || used.has(w.id));
    const unknown = [...used].filter((id) => !workshops.some((w) => w.id === id));
    return [
      ...cols.map((w) => ({ id: w.id, label: w.label, location: w.locationLabel, invalid: !w.inRotation })),
      ...unknown.map((id) => ({ id, label: "Atelier inconnu", location: "", invalid: true })),
    ];
  }, [draft, workshops]);

  const shortTeam = (id: string) => {
    const t = teamById.get(id);
    if (!t) return "Équipe inconnue";
    return t.number !== null ? `n° ${t.number} ${t.name}` : t.name;
  };

  const apply = (step: GridStep) => {
    if (step.draft !== draft) onEdit(step.draft);
    setSelection(step.selection);
    setMessage(step.message);
  };
  const click = (target: GridTarget) => {
    if (frozenBefore !== undefined && target.round < frozenBefore) {
      setSelection(null);
      setMessage(`Tour ${target.round} commencé : il n'est plus modifiable.`);
      return;
    }
    apply(clickGrid(draft, selection, target, ctx));
  };

  const isSelectedTeam = (round: number, id: string) =>
    selection?.kind === "team" && selection.round === round && selection.teamId === id;
  const isSelectedMatch = (round: number, workshopId: string) =>
    selection?.kind === "match" && selection.round === round && selection.workshopId === workshopId;
  const shown = (teamCategory: string | undefined) => categoryId === "" || teamCategory === categoryId;
  // Rencontre d'un groupe fusionné : affichée pour chacune de ses catégories.
  const matchShown = (groupId: string) =>
    categoryId === "" || (groupOfCategory.get(categoryId) ?? categoryId) === groupId;

  const selectedTeamPlays =
    selection?.kind === "team" &&
    draft.matches.some(
      (m) =>
        m.phase === "rotation" && m.round === selection.round && m.teams.some((t) => t.teamId === selection.teamId),
    );

  function focusConflict(c: Conflict) {
    if (c.round === undefined) return;
    setCategoryId("");
    const target =
      c.workshopId !== undefined && matchAt(draft, c.round, c.workshopId)
        ? cellId(prefix, c.round, c.workshopId)
        : c.teamIds[0] !== undefined
          ? teamId(prefix, c.round, c.teamIds[0])
          : roundId(prefix, c.round);
    // Après le rendu sans filtre de catégorie.
    requestAnimationFrame(() => {
      const el = document.getElementById(target) ?? document.getElementById(roundId(prefix, c.round!));
      el?.scrollIntoView({ block: "center", inline: "center" });
      el?.focus();
    });
  }

  const teamButton = (round: number, id: string, level: MarkLevel | undefined, label: string) => {
    const pressed = isSelectedTeam(round, id);
    const tag = categoryTag.get(teamById.get(id)?.categoryId ?? "");
    return (
      <button
        key={id}
        id={teamId(prefix, round, id)}
        type="button"
        aria-pressed={pressed}
        aria-label={`${label}${tag ? ` (${tag.label})` : ""}, tour ${round}${level ? `, conflit ${LEVEL_TEXT[level]}` : ""}`}
        onClick={() => click({ kind: "team", round, teamId: id })}
        className={`w-full px-1.5 py-1 text-left text-xs leading-tight focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-accent ${
          pressed ? "bg-primary text-on-primary" : "bg-background"
        } ${level ? LEVEL_BORDER[level] : "border border-muted"}`}
      >
        {level && (
          <span aria-hidden="true" className={`mr-1 px-1 font-bold ${LEVEL_BADGE[level]}`}>
            !
          </span>
        )}
        {label}
        {tag && <CategoryBadge {...tag} />}
      </button>
    );
  };

  const colCount = columns.length + 2;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full max-w-56">
          <Field label="Catégorie affichée">
            <Select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                // Une sélection masquée par le filtre ne doit pas rester active.
                if (selection) {
                  setSelection(null);
                  setMessage("Sélection annulée (catégorie affichée modifiée).");
                }
              }}
            >
              <option value="">Toutes les catégories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={!canUndo}
          onClick={onUndo}
          aria-label="Annuler la dernière modification"
        >
          Annuler
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!canRedo}
          onClick={onRedo}
          aria-label="Rétablir la dernière modification annulée"
        >
          Rétablir
        </Button>
        {selection?.kind === "team" && (
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              apply(
                selectedTeamPlays
                  ? restTeam(draft, selection.round, selection.teamId, ctx)
                  : playTeam(draft, selection.round, selection.teamId, ctx),
              )
            }
          >
            {selectedTeamPlays ? "Mettre au repos" : "Faire jouer"}
          </Button>
        )}
        {selection && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setSelection(null);
              setMessage("Sélection annulée.");
            }}
          >
            Annuler la sélection
          </Button>
        )}
      </div>

      <p role="status" aria-live="polite" className="min-h-5 text-sm">
        {message ?? "Cliquez sur une équipe ou une rencontre pour commencer un ajustement."}
      </p>

      <div
        className="max-h-[75vh] overflow-auto border-2 border-primary"
        role="region"
        tabIndex={0}
        aria-label="Grille de rotation (défilable)"
      >
        <table className="w-max min-w-full border-collapse text-sm">
          <caption className="sr-only">
            Grille de rotation : une ligne par tour, une colonne par atelier, et la colonne des équipes au repos.
          </caption>
          <thead className="sticky top-0 z-20 bg-primary font-heading text-on-primary">
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-30 bg-primary p-2 text-left text-lg leading-none font-normal tracking-wide"
              >
                Tour
              </th>
              {columns.map((c) => (
                <th
                  key={c.id}
                  scope="col"
                  className="min-w-36 p-2 text-left align-bottom text-lg leading-none font-normal tracking-wide"
                >
                  <span className="block">{c.label}</span>
                  {c.location && (
                    <span className="block font-body text-xs font-normal text-on-primary/80">{c.location}</span>
                  )}
                  {c.invalid && (
                    <span className="block font-body text-xs font-semibold text-secondary">pas en rotation</span>
                  )}
                </th>
              ))}
              <th
                scope="col"
                className="min-w-40 p-2 text-left align-bottom text-lg leading-none font-normal tracking-wide"
              >
                Au repos
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              if (row.kind === "day")
                return (
                  <tr key={`jour-${row.dayIndex}`}>
                    <th
                      scope="colgroup"
                      colSpan={colCount}
                      className="border-t-4 border-secondary bg-primary p-2 text-left font-heading text-xl leading-none font-normal tracking-wide text-secondary"
                    >
                      <span className="sticky left-2">
                        Jour {row.dayIndex} — {formatDay(row.date)}
                      </span>
                    </th>
                  </tr>
                );
              if (row.kind === "break")
                return (
                  <tr key={`bloc-${row.breakIndex}`} className="bg-secondary/30 font-semibold">
                    <td colSpan={colCount} className="p-2 text-xs">
                      <span className="sticky left-2">
                        {hhmm(row.start)}
                        {row.start !== row.end ? ` – ${hhmm(row.end)}` : ""} ·{" "}
                        {timelineEntryTitle(row.breakKind, row.label)}
                      </span>
                    </td>
                  </tr>
                );
              const round = row.round;
              const resting = restingTeams(draft, round, ctx).filter((t) => shown(t.categoryId));
              return (
                <tr key={`tour-${round}`} className="border-t-2 border-primary/20 align-top">
                  <th
                    scope="row"
                    id={roundId(prefix, round)}
                    tabIndex={-1}
                    className="sticky left-0 z-10 bg-background p-2 text-left whitespace-nowrap"
                  >
                    <span className="block font-heading text-xl leading-none font-normal tracking-wide">
                      Tour {round}
                    </span>
                    <span className="block text-xs font-normal text-muted">{hhmm(row.start)}</span>
                  </th>
                  {columns.map((col) => {
                    const match = matchAt(draft, round, col.id);
                    const level = marks.cell(`${round}|${col.id}`);
                    const where = `Tour ${round}, ${workshopLabel.get(col.id) ?? col.label}`;
                    if (match && !matchShown(match.groupId))
                      return (
                        <td key={col.id} className="p-1">
                          <span className="block border border-dashed border-muted p-1 text-xs text-muted">
                            Occupé ({groupLabel.get(match.groupId) ?? "autre catégorie"})
                          </span>
                        </td>
                      );
                    if (!match)
                      return (
                        <td key={col.id} className="p-1">
                          <button
                            id={cellId(prefix, round, col.id)}
                            type="button"
                            aria-label={`${where} : case libre`}
                            onClick={() => click({ kind: "cell", round, workshopId: col.id })}
                            className="block w-full border border-dashed border-muted p-1 text-left text-xs text-muted focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-accent"
                          >
                            Libre
                          </button>
                        </td>
                      );
                    const pressed = isSelectedMatch(round, col.id);
                    return (
                      <td key={col.id} className="p-1">
                        <div
                          className={`flex flex-col gap-1 p-1 ${level ? LEVEL_BORDER[level] : ""} ${pressed ? "bg-accent/15" : ""}`}
                        >
                          <button
                            id={cellId(prefix, round, col.id)}
                            type="button"
                            aria-pressed={pressed}
                            aria-label={`Rencontre — ${where}, ${groupLabel.get(match.groupId) ?? ""}${level ? `, conflit ${LEVEL_TEXT[level]}` : ""}. Sélectionner pour déplacer.`}
                            onClick={() => click({ kind: "cell", round, workshopId: col.id })}
                            className={`flex items-center justify-between gap-1 px-1 py-0.5 text-left text-xs font-semibold focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-accent ${
                              pressed ? "bg-primary text-on-primary" : "bg-secondary text-on-secondary"
                            }`}
                          >
                            <span>{groupLabel.get(match.groupId) ?? "Rencontre"}</span>
                            {level && (
                              <span aria-hidden="true" className={`px-1 ${LEVEL_BADGE[level]}`}>
                                {LEVEL_TEXT[level]}
                              </span>
                            )}
                          </button>
                          {match.teams.map((t) =>
                            teamButton(round, t.teamId, marks.team(round, t.teamId), shortTeam(t.teamId)),
                          )}
                        </div>
                      </td>
                    );
                  })}
                  <td className="p-1">
                    <div className="flex flex-col gap-1">
                      {resting.length === 0 && <span className="text-xs text-muted">—</span>}
                      {resting.map((t) => teamButton(round, t.id, marks.team(round, t.id), shortTeam(t.id)))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ConflictList conflicts={conflicts} onSelect={focusConflict} />
    </div>
  );
}

/** Liste des conflits : bloquants d'abord ; ceux qui portent sur un tour mènent à la case concernée. */
function ConflictList({ conflicts, onSelect }: { conflicts: Conflict[]; onSelect: (c: Conflict) => void }) {
  const sorted = [...conflicts].sort((a, b) => (a.level === b.level ? 0 : a.level === "blocking" ? -1 : 1));
  const blocking = conflicts.filter((c) => c.level === "blocking").length;
  return (
    <section aria-labelledby="conflits-titre" className="flex flex-col gap-2 text-sm">
      <h3 id="conflits-titre" className="font-heading text-2xl leading-none tracking-wide">
        Conflits ({blocking} bloquant{blocking > 1 ? "s" : ""}, {conflicts.length - blocking} avertissement
        {conflicts.length - blocking > 1 ? "s" : ""})
      </h3>
      {sorted.length === 0 ? (
        <p>Aucun conflit : toutes les règles sont respectées.</p>
      ) : (
        <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
          {sorted.map((c, i) => {
            const text = (
              <>
                <span className={`mr-2 px-1 text-xs font-semibold ${LEVEL_BADGE[c.level]}`}>
                  {c.level === "blocking" ? "Bloquant" : "Avertissement"}
                </span>
                {c.message}
              </>
            );
            return (
              <li key={i} className={`p-1 ${LEVEL_BORDER[c.level]}`}>
                {c.round !== undefined ? (
                  <button
                    type="button"
                    onClick={() => onSelect(c)}
                    className="w-full text-left underline-offset-2 hover:underline focus-visible:outline-3 focus-visible:outline-accent"
                  >
                    {text}
                    <span className="sr-only"> (aller au tour {c.round})</span>
                  </button>
                ) : (
                  <span>{text}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

"use client";

import type { CellState, TableCell, TableColumn } from "@/lib/results/table";

const hhmm = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

export const STATE_LABELS: Record<CellState, string> = {
  missing: "manquant",
  ongoing: "en cours",
  upcoming: "à venir",
  saved: "saisi ✓",
  forfeit: "forfait",
  corrected: "corrigé",
};
const STATE_CLASSES: Record<CellState, string> = {
  missing: "border-2 border-primary font-semibold text-primary",
  ongoing: "border-2 border-primary",
  upcoming: "border-2 border-dashed border-primary/40 text-muted",
  saved: "border-2 border-primary/40",
  forfeit: "border-2 border-primary/40 italic",
  corrected: "border-2 border-primary/40 underline decoration-dotted",
};

/** Ligne d'un atelier ; `closed` : atelier fermé (rencontres neutralisées, ligne barrée). */
export type GridRow = { workshopId: string; label: string; closed?: boolean };
export type FreeSlot = { breakIndex: number; workshopId: string };

export type ScoreGridProps = {
  columns: TableColumn[];
  rows: GridRow[];
  /** Rencontres du jour (catégorie filtrée). */
  cells: TableCell[];
  /** Colonne mise en avant et son libellé (« en cours » / « prochain »). */
  highlight: { key: string; label: string } | null;
  /** Blocs libres du jour : « Ajouter un résultat » dans leur case. */
  freeSlots: FreeSlot[];
  readOnly: boolean;
  /** Libellé court (numéros d'équipes) et libellé accessible (noms) d'une rencontre. */
  shortLabel: (c: TableCell) => string;
  longLabel: (c: TableCell) => string;
  onOpen: (matchId: string) => void;
  onAddFree: (slot: FreeSlot) => void;
};

/** Grille ateliers × tours d'un jour : une case par rencontre, avec son état. */
export function ScoreGrid(props: ScoreGridProps) {
  const { columns, highlight } = props;
  const cellsAt = (workshopId: string, col: TableColumn) =>
    props.cells.filter(
      (c) =>
        c.workshopId === workshopId &&
        (col.round !== null ? c.round === col.round : c.phase === "rupture" && c.breakIndex === col.breakIndex),
    );

  return (
    <>
      <div className="overflow-x-auto border-2 border-primary/40">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">Rencontres par atelier et par tour</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 bg-paper p-2 text-left">
                Atelier
              </th>
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-current={col.key === highlight?.key ? "time" : undefined}
                  className={`min-w-28 p-2 text-left ${col.key === highlight?.key ? "bg-primary text-on-primary" : ""}`}
                >
                  {col.label}
                  <span className="block text-xs font-normal">
                    {hhmm.format(new Date(col.start))}
                    {col.key === highlight?.key ? ` · ${highlight.label}` : ""}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {props.rows.map((row) => (
              <tr key={row.workshopId} className={`border-t border-primary/40 ${row.closed ? "bg-paper" : ""}`}>
                <th scope="row" className="sticky left-0 bg-paper p-2 text-left font-semibold">
                  <span className={row.closed ? "line-through" : undefined}>{row.label}</span>
                  {row.closed && <span className="block text-xs font-normal">Atelier fermé</span>}
                </th>
                {columns.map((col) => {
                  const free = props.freeSlots.find(
                    (f) => f.breakIndex === col.breakIndex && f.workshopId === row.workshopId,
                  );
                  return (
                    <td key={col.key} className={`p-1 align-top ${col.key === highlight?.key ? "bg-primary/10" : ""}`}>
                      <div className="flex flex-col gap-1">
                        {cellsAt(row.workshopId, col).map((c) => (
                          <button
                            key={c.matchId}
                            type="button"
                            onClick={() => props.onOpen(c.matchId)}
                            aria-label={`${col.label} · ${row.label} · ${props.longLabel(c)} : ${row.closed ? "atelier fermé, " : ""}${c.check ? "à vérifier, " : ""}${STATE_LABELS[c.state]}`}
                            className={`min-h-11 px-2 py-1 text-left ${row.closed ? "border-2 border-dashed border-primary/40 text-muted line-through" : STATE_CLASSES[c.state]} ${c.check ? "outline outline-2 outline-primary" : ""}`}
                          >
                            <span className="block">{props.shortLabel(c)}</span>
                            <span className="block text-xs">
                              {row.closed ? "fermé · " : ""}
                              {c.check ? "⚠ à vérifier" : STATE_LABELS[c.state]}
                              {c.forfeitTeamIds.length > 1 ? " ×2" : ""}
                            </span>
                          </button>
                        ))}
                        {free && !props.readOnly && (
                          <button
                            type="button"
                            onClick={() => props.onAddFree(free)}
                            className="min-h-11 border-2 border-primary px-2 text-left text-primary"
                          >
                            + Ajouter un résultat
                          </button>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">
        Légende : manquant (créneau terminé, rien de saisi) · en cours · saisi ✓ · forfait (×2 : double forfait) ·
        corrigé (au moins une correction) · à venir · ⚠ à vérifier (forfait à contrôler) · ligne barrée : atelier fermé
        (ses rencontres ne comptent pas).
      </p>
    </>
  );
}

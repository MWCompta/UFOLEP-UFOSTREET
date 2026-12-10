/**
 * Planning global : grille tours x ateliers de toutes les équipes, A4 paysage.
 * Un intertitre par jour ; au-delà de 8 ateliers les colonnes sont réparties
 * sur plusieurs tableaux successifs (colonne « Tour / Horaire » répétée) ;
 * avec `perCategory`, une grille par catégorie, un saut de page entre elles.
 * Définition pdfmake pure ; aucune donnée de joueur·se.
 */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { globalGrid, versionLabel } from "@/lib/schedule/views";
import { FILL_BREAK, baseDoc, dayTitle, eventLines, timeRange, type PdfTournament, type Snapshot } from "./common";

export const MAX_WORKSHOP_COLUMNS = 8;

export type GlobalGridInput = {
  snapshot: Snapshot;
  version: number | null;
  publishedAt: string | null;
  tournament: PdfTournament;
  /** null : toutes les catégories. */
  categoryId: string | null;
  /** Une grille par catégorie (ou seulement `categoryId` si renseigné). */
  perCategory: boolean;
};

type Grid = ReturnType<typeof globalGrid>;
type Workshop = Grid["days"][number]["workshops"][number];

/** Répartit les ateliers en groupes de taille proche, de 8 au plus. */
export function chunkWorkshops<T>(items: T[]): T[][] {
  if (items.length === 0) return [[]];
  const parts = Math.ceil(items.length / MAX_WORKSHOP_COLUMNS);
  const size = Math.ceil(items.length / parts);
  return Array.from({ length: parts }, (_, i) => items.slice(i * size, (i + 1) * size));
}

function dayTable(day: Grid["days"][number], workshops: Workshop[]): Content {
  const header: TableCell[] = [
    { text: "Tour / Horaire", style: "tableHeader" },
    ...workshops.map((w) => ({
      stack: [{ text: w.label, bold: true }, ...(w.locationLabel ? [{ text: w.locationLabel, fontSize: 7 }] : [])],
      style: "tableHeader",
    })),
  ];
  const span = 1 + workshops.length;
  const body: TableCell[][] = [header];
  for (const r of day.rows) {
    const when = timeRange(r.slot.start, r.slot.end);
    const first: TableCell = { text: `${r.slot.title}\n${when}`, bold: true, noWrap: true };
    if (r.slot.kind === "break") {
      body.push([
        { text: `${r.slot.title} · ${when}`, colSpan: span, italics: true, fillColor: FILL_BREAK },
        ...Array.from({ length: span - 1 }, () => ({})),
      ]);
    } else {
      body.push([first, ...workshops.map((w) => ({ text: (r.cells[w.id] ?? []).join("\n"), fontSize: 9 }))]);
    }
  }
  return {
    table: { headerRows: 1, dontBreakRows: true, widths: [78, ...workshops.map(() => "*")], body },
    layout: { paddingTop: () => 3, paddingBottom: () => 3 },
    margin: [0, 0, 0, 10],
  };
}

function gridContent(snapshot: Snapshot, categoryId: string | null): Content[] {
  const out: Content[] = [];
  const grid = globalGrid(snapshot, categoryId);
  for (const day of grid.days) {
    if (day.rows.length === 0) continue;
    const title = dayTitle(day.dayIndex, day.date);
    const chunks = chunkWorkshops(day.workshops);
    chunks.forEach((chunk, i) => {
      out.push({
        text: chunks.length > 1 ? `${title} (ateliers ${i + 1}/${chunks.length})` : title,
        style: "subtitle",
        margin: [0, 6, 0, 4],
        // Le titre reste avec son tableau.
        keepWithNext: true,
      } as Content);
      out.push(dayTable(day, chunk));
    });
  }
  return out;
}

export function globalGridDoc(input: GlobalGridInput): TDocumentDefinitions {
  const { snapshot } = input;
  const heading = (cat?: string): Content[] => [
    ...eventLines(input.tournament),
    { text: cat ? `Planning global · ${cat}` : "Planning global", style: "title", margin: [0, 0, 0, 4] },
  ];
  const content: Content[] = [];
  if (!input.perCategory) {
    const cat = input.categoryId ? snapshot.categories.find((c) => c.id === input.categoryId)?.label : undefined;
    content.push(...heading(cat), ...gridContent(snapshot, input.categoryId));
  } else {
    const cats = snapshot.categories.filter((c) => input.categoryId === null || c.id === input.categoryId);
    for (const c of cats) {
      if (!snapshot.matches.some((m) => m.categoryId === c.id)) continue;
      content.push({
        ...(content.length > 0 ? { pageBreak: "before" as const } : {}),
        stack: [...heading(c.label), ...gridContent(snapshot, c.id)],
      });
    }
  }
  const doc = baseDoc({
    title: `Planning global — ${input.tournament.name}`,
    versionLabel: versionLabel(input.version, input.publishedAt),
    tournamentName: input.tournament.name,
    content,
  });
  return { ...doc, pageOrientation: "landscape" };
}

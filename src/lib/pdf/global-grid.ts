/**
 * Planning global : grille tours x ateliers de toutes les équipes, A4 paysage.
 * Un intertitre par jour ; au-delà de 8 ateliers les colonnes sont réparties
 * sur plusieurs tableaux successifs (colonne « Tour / Horaire » répétée) ;
 * avec `perCategory`, une grille par groupe de rencontre (la catégorie, ou les
 * catégories regroupées : « Mixte + Féminine »), un saut de page entre elles.
 * Définition pdfmake pure ; aucune donnée de joueur·se.
 */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { globalGrid, groupOfCategory, versionLabel, type GridMatch } from "@/lib/schedule/views";
import { FILL_BREAK, baseDoc, dayTitle, eventLines, timeRange, type PdfTournament, type Snapshot } from "./common";

export const MAX_WORKSHOP_COLUMNS = 8;

export type GlobalGridInput = {
  snapshot: Snapshot;
  version: number | null;
  publishedAt: string | null;
  tournament: PdfTournament;
  /** null : toutes les catégories. */
  categoryId: string | null;
  /** Une grille par groupe de rencontre (ou seulement celui de `categoryId` si renseigné). */
  perCategory: boolean;
};

type Grid = ReturnType<typeof globalGrid>;
type Workshop = Grid["days"][number]["workshops"][number];

/** Texte d'une case : nom du groupe fusionné, puis une équipe par ligne (catégorie entre parenthèses). */
function cellText(matches: GridMatch[]): string {
  return matches
    .flatMap((m) => [
      ...(m.groupLabel ? [m.groupLabel] : []),
      ...m.teams.map((t) => (t.category ? `${t.label} (${t.category.label})` : t.label)),
    ])
    .join("\n");
}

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
      body.push([first, ...workshops.map((w) => ({ text: cellText(r.cells[w.id] ?? []), fontSize: 9 }))]);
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
  // Titre d'un groupe : la catégorie seule, ou le nom du groupe fusionné (« Mixte + Féminine »).
  const groupTitle = (groupId: string): string | undefined => {
    const cats = snapshot.categories.filter((c) => c.groupId === groupId);
    if (cats.length <= 1) return cats[0]?.label;
    return snapshot.matches.find((m) => m.groupId === groupId)?.groupLabel ?? cats.map((c) => c.label).join(" + ");
  };
  const content: Content[] = [];
  if (!input.perCategory) {
    // Filtre sur une catégorie : la grille montre tout son groupe, le titre le nomme.
    const cat = input.categoryId ? groupTitle(groupOfCategory(snapshot, input.categoryId)) : undefined;
    content.push(...heading(cat), ...gridContent(snapshot, input.categoryId));
  } else {
    // Un groupe par grille, dans l'ordre de sa première catégorie.
    const only = input.categoryId === null ? null : groupOfCategory(snapshot, input.categoryId);
    const groupIds = [...new Set(snapshot.categories.map((c) => c.groupId))].filter((g) => only === null || g === only);
    for (const groupId of groupIds) {
      const cats = snapshot.categories.filter((c) => c.groupId === groupId);
      if (!snapshot.matches.some((m) => m.groupId === groupId)) continue;
      content.push({
        ...(content.length > 0 ? { pageBreak: "before" as const } : {}),
        stack: [...heading(groupTitle(groupId)), ...gridContent(snapshot, cats[0].id)],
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

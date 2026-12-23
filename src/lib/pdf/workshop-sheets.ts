/**
 * Fiches d'atelier (une page par atelier) : atelier, terrain, éducateur·rices
 * (seulement si fournis : fiche imprimée par le chargé), barème en une ligne,
 * rencontres tour par tour avec cases de score vides, pauses intercalées, QR.
 * Définition pdfmake pure.
 */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { versionLabel, workshopSheet } from "@/lib/schedule/views";
import {
  FILL_BREAK,
  baseDoc,
  dayTitle,
  eventLines,
  hhmm,
  pageHeader,
  timeRange,
  type PdfTournament,
  type Snapshot,
} from "./common";

export type WorkshopSheetsInput = {
  snapshot: Snapshot;
  version: number | null;
  publishedAt: string | null;
  tournament: PdfTournament;
  workshopIds: string[];
  urls: Record<string, string>;
  qr: Record<string, string>;
  /** Prénoms des éducateur·rices : fiche du chargé seulement, jamais depuis une page publique. */
  educators?: Record<string, string>;
  ruleSummary?: Record<string, string>;
};

type Sheet = NonNullable<ReturnType<typeof workshopSheet>>;
type Step = Sheet["steps"][number];

const COLUMNS = ["Tour", "Horaire", "Équipe A", "", "Équipe B", "Score A", "Score B"];
const SPAN = COLUMNS.length;
const span = (cell: TableCell): TableCell[] => [cell, ...Array.from({ length: SPAN - 1 }, () => ({}))];
// Nouvel objet à chaque case : pdfmake annote les cellules en place.
const scoreBox = (): TableCell => ({ text: " ", margin: [0, 6, 0, 6] });

function stepRows(st: Step): TableCell[][] {
  const when = timeRange(st.slot.start, st.slot.end);
  if (st.matches.length === 0 && st.note) {
    return [
      [
        { text: st.slot.title, bold: true },
        { text: when, noWrap: true },
        { text: st.note, colSpan: SPAN - 2, bold: true },
        ...Array.from({ length: SPAN - 3 }, () => ({})),
      ],
    ];
  }
  if (st.matches.length === 0) {
    if (st.slot.kind === "break") {
      return [
        [
          { text: "", fillColor: FILL_BREAK },
          { text: when, noWrap: true, fillColor: FILL_BREAK },
          { text: st.slot.title, colSpan: SPAN - 2, italics: true, fillColor: FILL_BREAK },
          ...Array.from({ length: SPAN - 3 }, () => ({})),
        ],
      ];
    }
    return [
      [
        st.slot.title,
        { text: when, noWrap: true },
        { text: "Pas de rencontre", colSpan: SPAN - 2, italics: true },
        ...Array.from({ length: SPAN - 3 }, () => ({})),
      ],
    ];
  }
  const rows: TableCell[][] = [];
  for (const m of st.matches) {
    // Groupe fusionné : son nom sous le tour.
    const title: TableCell = m.groupLabel
      ? { stack: [{ text: st.slot.title, bold: true }, { text: m.groupLabel, fontSize: 8 }] }
      : { text: st.slot.title, bold: true };
    // Passages (heure prévue par équipe) : une ligne par équipe, une case de score.
    if (m.plannedAt.some((at) => at !== null)) {
      m.teams.forEach((t, i) => {
        const at = m.plannedAt[i];
        rows.push([
          title,
          { text: at ? hhmm(at) : when, noWrap: true },
          { text: t, colSpan: 3, bold: true },
          {},
          {},
          scoreBox(),
          { text: "", fillColor: FILL_BREAK },
        ]);
      });
      continue;
    }
    const [a, ...others] = m.teams;
    rows.push([
      title,
      { text: when, noWrap: true },
      { text: a ?? "", bold: true },
      { text: "contre", alignment: "center" },
      { text: others.join("\n"), bold: true },
      scoreBox(),
      scoreBox(),
    ]);
  }
  return rows;
}

function sheetTable(sheet: Sheet, days: Snapshot["days"]): Content {
  const dayIndexes = [...new Set(sheet.steps.map((s) => s.slot.dayIndex))];
  const body: TableCell[][] = [
    COLUMNS.map((c, i) => ({
      text: i === 3 ? "contre" : c,
      style: "tableHeader",
      alignment: i === 3 ? "center" : "left",
    })),
  ];
  for (const d of dayIndexes) {
    if (dayIndexes.length > 1) {
      const date = days.find((x) => x.dayIndex === d)?.date;
      body.push(span({ text: dayTitle(d, date), colSpan: SPAN, style: "dayRow" }));
    }
    for (const st of sheet.steps.filter((s) => s.slot.dayIndex === d)) body.push(...stepRows(st));
  }
  return {
    table: { headerRows: 1, dontBreakRows: true, widths: [54, 66, "*", 34, "*", 40, 40], body },
    layout: { paddingTop: () => 4, paddingBottom: () => 4 },
  };
}

export function workshopSheetsDoc(input: WorkshopSheetsInput): TDocumentDefinitions {
  const label = versionLabel(input.version, input.publishedAt);
  const pages: Content[] = [];
  for (const id of input.workshopIds) {
    const sheet = workshopSheet(input.snapshot, id);
    if (!sheet) continue;
    const educators = input.educators?.[id]?.trim();
    const rule = input.ruleSummary?.[id]?.trim();
    pages.push({
      ...(pages.length > 0 ? { pageBreak: "before" as const } : {}),
      stack: [
        pageHeader(
          [
            ...eventLines(input.tournament),
            { text: sheet.workshop.label, style: "title" },
            ...(sheet.workshop.locationLabel ? [{ text: sheet.workshop.locationLabel, style: "subtitle" }] : []),
            ...(educators ? [{ text: `Éducateur·rices : ${educators}`, style: "meta" }] : []),
            ...(rule ? [{ text: `Barème : ${rule}`, style: "meta" }] : []),
          ],
          input.qr[id],
          input.urls[id],
        ),
        sheetTable(sheet, input.snapshot.days),
      ],
    });
  }
  return baseDoc({
    title: `Fiches d'atelier — ${input.tournament.name}`,
    versionLabel: label,
    tournamentName: input.tournament.name,
    content: pages,
  });
}

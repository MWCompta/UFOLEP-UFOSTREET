/**
 * Feuilles d'équipe (une page par équipe) : en-tête de l'événement, numéro,
 * nom et catégorie de l'équipe, parcours complet (tours, ruptures, pauses et
 * repos intercalés), QR vers la page publique. Définition pdfmake pure.
 */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { teamItinerary, versionLabel, type ItineraryStep } from "@/lib/schedule/views";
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

export type TeamSheetsInput = {
  snapshot: Snapshot;
  version: number | null;
  publishedAt: string | null;
  tournament: PdfTournament;
  teamNumbers: number[];
  /** URL absolue de la page publique de chaque équipe. */
  urls: Record<number, string>;
  /** QR (SVG) de chaque URL ; absent : pas de QR. */
  qr: Record<number, string>;
};

const COLUMNS = ["Tour", "Horaire", "Terrain", "Activité", "Adversaire"];

/** Colonne « Adversaire » d'une rencontre. */
function opponentText(st: ItineraryStep): string {
  if (st.passage) return `Passage n° ${st.passage.order}${st.passage.at ? ` à ${hhmm(st.passage.at)}` : ""}`;
  if (st.format === "together") return "Toutes les équipes";
  return st.opponents.join("\n");
}

function stepRow(st: ItineraryStep): TableCell[] {
  const when = timeRange(st.slot.start, st.slot.end);
  if (st.status === "break") {
    return [
      { text: "", fillColor: FILL_BREAK },
      { text: when, noWrap: true, fillColor: FILL_BREAK },
      { text: st.slot.title, colSpan: 3, italics: true, fillColor: FILL_BREAK },
      {},
      {},
    ];
  }
  if (st.status === "rest") {
    return [st.slot.title, { text: when, noWrap: true }, "—", { text: "Repos", italics: true }, ""];
  }
  return [
    { text: st.slot.title, bold: true },
    { text: when, noWrap: true },
    st.locationLabel ?? "",
    st.groupLabel
      ? { stack: [{ text: st.workshopLabel ?? "", bold: true }, { text: st.groupLabel, fontSize: 8 }] }
      : { text: st.workshopLabel ?? "", bold: true },
    opponentText(st),
  ];
}

function itineraryTable(steps: ItineraryStep[], days: Snapshot["days"]): Content {
  const dayIndexes = [...new Set(steps.map((s) => s.slot.dayIndex))];
  const body: TableCell[][] = [COLUMNS.map((c) => ({ text: c, style: "tableHeader" }))];
  for (const d of dayIndexes) {
    if (dayIndexes.length > 1) {
      const date = days.find((x) => x.dayIndex === d)?.date;
      body.push([{ text: dayTitle(d, date), colSpan: 5, style: "dayRow" }, {}, {}, {}, {}]);
    }
    for (const st of steps.filter((s) => s.slot.dayIndex === d)) body.push(stepRow(st));
  }
  return {
    table: { headerRows: 1, dontBreakRows: true, widths: [64, 66, "*", "*", "*"], body },
    layout: { paddingTop: () => 4, paddingBottom: () => 4 },
  };
}

export function teamSheetsDoc(input: TeamSheetsInput): TDocumentDefinitions {
  const label = versionLabel(input.version, input.publishedAt);
  const pages: Content[] = [];
  for (const n of input.teamNumbers) {
    const it = teamItinerary(input.snapshot, n);
    if (!it) continue;
    pages.push({
      ...(pages.length > 0 ? { pageBreak: "before" as const } : {}),
      stack: [
        pageHeader(
          [
            ...eventLines(input.tournament),
            { text: `Équipe n° ${it.team.number} ${it.team.name}`, style: "title" },
            { text: it.team.categoryLabel, style: "subtitle" },
          ],
          input.qr[n],
          input.urls[n],
        ),
        itineraryTable(it.steps, input.snapshot.days),
      ],
    });
  }
  return baseDoc({
    title: `Feuilles d'équipe — ${input.tournament.name}`,
    versionLabel: label,
    tournamentName: input.tournament.name,
    content: pages,
  });
}

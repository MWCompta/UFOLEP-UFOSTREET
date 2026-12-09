/**
 * Briques communes des PDF du planning (feuilles d'équipe, fiches d'atelier,
 * grille globale) : pied de page, styles, en-tête, sous-ensembles de
 * l'instantané. Pur : aucune dépendance à pdfmake à l'exécution (types seuls),
 * testable sans navigateur. Aucune donnée de joueur·se.
 */
import type {
  Content,
  ContentColumns,
  DynamicContent,
  StyleDictionary,
  TDocumentDefinitions,
} from "pdfmake/interfaces";
import type { PublishedSchedule } from "@/lib/schedule/published";

export type Snapshot = PublishedSchedule["snapshot"];

/** En-tête commun : nom, dates (texte déjà mis en forme) et lieu de l'événement. */
export type PdfTournament = { name: string; location: string; dates: string };

/** Polices déclarées dans `fonts.ts` (fichiers TTF auto-hébergés). */
export const FONT_TEXT = "Inter";
export const FONT_TITLE = "BebasNeue";

/** Gris clair des lignes de pause : lisible imprimé en noir et blanc. */
export const FILL_BREAK = "#e6e6e6";
export const FILL_HEADER = "#cccccc";

export const hhmm = (iso: string) => iso.slice(11, 16);
/** « 09:30 – 09:42 » ; l'heure seule pour un bloc sans durée (en parallèle). */
export const timeRange = (start: string, end: string) =>
  hhmm(start) === hhmm(end) ? hhmm(start) : `${hhmm(start)} – ${hhmm(end)}`;

const longDate = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** « Jour 1 · samedi 20 juin 2026 ». */
export function dayTitle(dayIndex: number, date: string | undefined): string {
  return date ? `Jour ${dayIndex} · ${longDate.format(new Date(`${date}T00:00:00Z`))}` : `Jour ${dayIndex}`;
}

/** Pied de page : « Planning version N du JJ/MM/AAAA HH:MM · <tournoi> · page X/Y » (ou « BROUILLON · … »). */
export function footer(versionLabel: string, tournamentName: string): DynamicContent {
  return (currentPage: number, pageCount: number) => ({
    text: `${versionLabel} · ${tournamentName} · page ${currentPage}/${pageCount}`,
    fontSize: 8,
    alignment: "center",
    margin: [36, 12, 36, 0],
  });
}

export const styles: StyleDictionary = {
  event: { font: FONT_TITLE, fontSize: 16 },
  title: { font: FONT_TITLE, fontSize: 30, lineHeight: 0.95 },
  subtitle: { fontSize: 11, bold: true },
  meta: { fontSize: 9 },
  tableHeader: { bold: true, fontSize: 9, fillColor: FILL_HEADER },
  dayRow: { bold: true, fontSize: 10 },
};

/** Squelette commun : A4 portrait, polices du thème, pied de page. */
export function baseDoc(input: {
  title: string;
  versionLabel: string;
  tournamentName: string;
  content: Content[];
}): TDocumentDefinitions {
  return {
    info: { title: input.title, creator: "UFO Street League", producer: "UFO Street League" },
    pageSize: "A4",
    pageOrientation: "portrait",
    pageMargins: [36, 36, 36, 48],
    defaultStyle: { font: FONT_TEXT, fontSize: 10 },
    styles,
    footer: footer(input.versionLabel, input.tournamentName),
    content: input.content,
  };
}

/** Bandeau d'en-tête : lignes de texte à gauche, QR (SVG) à droite. */
export function pageHeader(lines: Content[], qr: string | undefined, url: string | undefined): ContentColumns {
  return {
    columns: [
      { width: "*", stack: lines },
      qr
        ? {
            width: 96,
            stack: [
              { svg: qr, width: 90 },
              ...(url ? [{ text: "Planning à jour en ligne", fontSize: 7, alignment: "center" as const }] : []),
            ],
          }
        : { width: 0, text: "" },
    ],
    columnGap: 12,
    margin: [0, 0, 0, 12],
  };
}

/** Ligne de date et de lieu de l'événement. */
export function eventLines(t: PdfTournament): Content[] {
  return [
    { text: t.name, style: "event" },
    { text: [t.dates, t.location].filter(Boolean).join(" · "), style: "meta", margin: [0, 0, 0, 6] },
  ];
}

/** Chemins publics (QR) : mêmes URL que les pages publiques. */
export const publicTeamPath = (slug: string, n: number) => `/t/${slug}/equipe/${n}`;
export const publicWorkshopPath = (slug: string, id: string) => `/t/${slug}/atelier/${id}`;

/**
 * Sous-ensemble de l'instantané suffisant pour le parcours d'une équipe (ses
 * rencontres et leurs équipes) : la page publique n'envoie pas tout le
 * planning au navigateur.
 */
export function teamSubset(s: Snapshot, teamNumber: number): Snapshot {
  const team = s.teams.find((t) => t.number === teamNumber);
  const matches = team ? s.matches.filter((m) => m.teams.some((t) => t.teamId === team.teamId)) : [];
  const ids = new Set(matches.flatMap((m) => m.teams.map((t) => t.teamId)));
  if (team) ids.add(team.teamId);
  return { ...s, matches, teams: s.teams.filter((t) => ids.has(t.teamId)) };
}

/** Sous-ensemble de l'instantané suffisant pour la fiche d'un atelier. */
export function workshopSubset(s: Snapshot, workshopId: string): Snapshot {
  const matches = s.matches.filter((m) => m.workshopId === workshopId);
  return { ...s, matches, teams: [], workshops: s.workshops.filter((w) => w.id === workshopId) };
}

/** Nom de fichier sans accent ni espace : « feuilles-equipes-ufo-street-lyon.pdf ». */
export function pdfFileName(...parts: (string | number)[]): string {
  const slug = parts
    .map(String)
    .join(" ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return `${slug || "planning"}.pdf`;
}

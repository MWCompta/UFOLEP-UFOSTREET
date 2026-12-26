/**
 * Briques communes des PDF (planning, fiche d'inscription, palmarès, bilan) :
 * en-tête de logos, pied « Fais vivre le ballon », styles, sous-ensembles de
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
import { BRAND } from "@/lib/brand/assets";
import type { PublishedSchedule } from "@/lib/schedule/published";

export type Snapshot = PublishedSchedule["snapshot"];

/**
 * En-tête commun : nom, dates (texte déjà mis en forme) et lieu de l'événement ;
 * URL publique du logo de la structure organisatrice (absent : pas de logo au centre).
 */
export type PdfTournament = { name: string; location: string; dates: string; structureLogoUrl?: string | null };

/** Polices déclarées dans `fonts.ts` (fichiers TTF auto-hébergés). */
export const FONT_TEXT = "Inter";
export const FONT_TITLE = "BebasNeue";

/** Jaune UFOSTREET : trait sous l'en-tête et en-têtes de tableaux (gris clair en N&B, texte noir gras). */
export const BRAND_YELLOW = "#FFD400";
/** Gris clair des lignes de pause : lisible imprimé en noir et blanc. */
export const FILL_BREAK = "#e6e6e6";
export const FILL_HEADER = BRAND_YELLOW;

/** Largeur utile (A4, marges de 36 pt) : trait jaune de l'en-tête. */
const CONTENT_WIDTH = { portrait: 595.28 - 72, landscape: 841.89 - 72 } as const;
export type PdfOrientation = keyof typeof CONTENT_WIDTH;

/** pdfmake ne lit que PNG et JPEG : tout autre logo de structure est ignoré. */
const PDF_IMAGE = /\.(png|jpe?g)$/i;
function readableLogo(url: string | null | undefined): string | null {
  if (!url) return null;
  let path = url;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  return PDF_IMAGE.test(path) ? url : null;
}

/** Origine de la page (URL absolues des logos fixes) ; vide hors navigateur. */
export const pdfOrigin = () => (typeof window === "undefined" ? "" : window.location.origin);

/**
 * Images du dictionnaire pdfmake (URL absolues, téléchargées par pdfmake) : logos UFOLEP et
 * UFOLEP 54 couleur, UFOSTREET et League noirs ; `structure` si le logo est lisible (PNG/JPEG).
 */
export function pdfImages(origin: string, structureLogoUrl?: string | null): Record<string, string> {
  const images: Record<string, string> = {
    ufolep: `${origin}${BRAND.ufolep.color}`,
    ufolep54: `${origin}${BRAND.ufolep54.color}`,
    ufostreet: `${origin}${BRAND.ufostreet.black}`,
    league: `${origin}${BRAND.league.black}`,
  };
  const structure = readableLogo(structureLogoUrl);
  if (structure) images.structure = structure;
  return images;
}

/**
 * En-tête de logos (comme le bandeau du site) : UFOLEP à gauche, structure au centre (si présente),
 * UFOLEP 54 à droite ; trait jaune ; ligne de titre entre les logos UFOSTREET et UFOSTREET League.
 */
export function brandHeader(tournament: PdfTournament, title: string, orientation: PdfOrientation = "portrait"): Content {
  const structure = readableLogo(tournament.structureLogoUrl) !== null;
  // Logos UFOLEP centrés verticalement sur la hauteur de la rangée (54 pt avec structure, 38 sinon).
  const row = structure ? 54 : 38;
  const meta = [tournament.name, tournament.dates, tournament.location].filter(Boolean).join(" · ");
  return {
    stack: [
      {
        columns: [
          { width: "auto" as const, stack: [{ image: "ufolep", height: 30 }], margin: [0, (row - 30) / 2, 0, 0] },
          structure
            ? { width: "*" as const, stack: [{ image: "structure", fit: [200, 54], alignment: "center" }] }
            : { width: "*" as const, text: "" },
          { width: "auto" as const, stack: [{ image: "ufolep54", height: 38 }], margin: [0, (row - 38) / 2, 0, 0] },
        ],
        columnGap: 12,
      },
      {
        canvas: [
          { type: "line", x1: 0, y1: 0, x2: CONTENT_WIDTH[orientation], y2: 0, lineWidth: 3, lineColor: BRAND_YELLOW },
        ],
        margin: [0, 8, 0, 8],
      },
      {
        columns: [
          { width: "auto" as const, stack: [{ image: "ufostreet", height: 36 }] },
          {
            width: "*" as const,
            stack: [
              { text: title, style: "title" },
              ...(meta ? [{ text: meta, style: "meta" }] : []),
            ],
          },
          { width: "auto" as const, stack: [{ image: "league", height: 22 }], margin: [0, 7, 0, 0] },
        ],
        columnGap: 10,
      },
    ],
    margin: [0, 0, 0, 12],
  };
}

/** Copie du document sans le logo de structure (image et références remplacées par un vide). */
export function withoutStructureLogo(doc: TDocumentDefinitions): TDocumentDefinitions {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (node && typeof node === "object") {
      const o = node as Record<string, unknown>;
      if (o.image === "structure") return { text: "" };
      return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, strip(v)]));
    }
    return node;
  };
  const images = { ...((doc.images ?? {}) as Record<string, unknown>) };
  delete images.structure;
  return { ...doc, images: images as TDocumentDefinitions["images"], content: strip(doc.content) as Content };
}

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

/**
 * Pied de page : « Fais vivre le ballon » à gauche, « Planning version N du JJ/MM/AAAA HH:MM · <tournoi> »
 * (ou « BROUILLON · … ») au centre, « page X/Y » à droite.
 */
export function footer(versionLabel: string, tournamentName: string): DynamicContent {
  return (currentPage: number, pageCount: number) => ({
    columns: [
      { width: 110, text: "Fais vivre le ballon", font: FONT_TITLE, fontSize: 11 },
      { width: "*", text: `${versionLabel} · ${tournamentName}`, fontSize: 8, alignment: "center", margin: [0, 2, 0, 0] },
      { width: 110, text: `page ${currentPage}/${pageCount}`, fontSize: 8, alignment: "right", margin: [0, 2, 0, 0] },
    ],
    columnGap: 8,
    margin: [36, 14, 36, 0],
  });
}

export const styles: StyleDictionary = {
  title: { font: FONT_TITLE, fontSize: 30, lineHeight: 0.95 },
  subtitle: { fontSize: 11, bold: true },
  meta: { fontSize: 9 },
  tableHeader: { bold: true, fontSize: 9, fillColor: FILL_HEADER },
  dayRow: { bold: true, fontSize: 10 },
};

/**
 * Squelette commun : A4 (portrait par défaut), polices du thème, logos de la marque, pied de page.
 * `heading` : en-tête de logos en tête du document ; sans lui, chaque fiche place le sien (`brandHeader`).
 */
export function baseDoc(input: {
  title: string;
  versionLabel: string;
  tournament: PdfTournament;
  content: Content[];
  heading?: string;
  orientation?: PdfOrientation;
  /** Origine des logos fixes ; celle de la page par défaut. */
  origin?: string;
}): TDocumentDefinitions {
  const orientation = input.orientation ?? "portrait";
  return {
    info: { title: input.title, creator: "UFO Street League", producer: "UFO Street League" },
    pageSize: "A4",
    pageOrientation: orientation,
    pageMargins: [36, 36, 36, 48],
    defaultStyle: { font: FONT_TEXT, fontSize: 10 },
    styles,
    images: pdfImages(input.origin ?? pdfOrigin(), input.tournament.structureLogoUrl),
    footer: footer(input.versionLabel, input.tournament.name),
    content: input.heading
      ? [brandHeader(input.tournament, input.heading, orientation), ...input.content]
      : input.content,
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

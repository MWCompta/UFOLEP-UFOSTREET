/**
 * Exports Excel de clôture (spec module 6a § 5.2, § 5.3) : résultats (une feuille par unité de
 * classement et « Rencontres »), participant·es (équipes ayant pris part et leurs joueur·ses), liste
 * des qualifiées. Fabriqués dans le navigateur : `ExcelJS` est le build navigateur chargé à la
 * demande, sauf si l'appelant (tests) en fournit un. Toute chaîne est écrite en cellule texte
 * (format « @ ») : un nom commençant par `=`, `+`, `-` ou `@` n'est jamais interprété comme formule.
 */
import type ExcelJSType from "exceljs";
import { z } from "zod";
import { placeLabel } from "@/lib/finals/views";
import { addBrandTitle, styleHeaderRow, type ExcelBrand } from "@/lib/excel/brand";
import { AFFILIATION_LABELS, AFFILIATIONS, hasAffiliationNumber, type Affiliation } from "@/lib/registration/forms";
import { loadExcelJs } from "@/lib/registration/load-exceljs";
import { closureTeamLabel } from "./team-label";
import { teamStatusLabel, type TeamStatus } from "@/domain/tournament/team-status";
import type { Closure, ClosureMatch, ClosureUnit } from "./results";

type ExcelJS = typeof ExcelJSType;
type Cell = string | number | null;

/** Statuts des équipes ayant pris part au tournoi (exports Participants). */
export const PARTICIPATING_STATUSES: readonly TeamStatus[] = ["confirmed", "present", "forfeit"];

export type ParticipantPlayer = {
  lastName: string;
  firstName: string;
  /** AAAA-MM-JJ. */
  birthDate: string;
  gender: "F" | "M" | "X" | null;
  streetNumber: string | null;
  street: string;
  postalCode: string;
  city: string;
  parentalConsent: boolean;
  imageConsent: boolean;
  affiliation: Affiliation;
  licenceNumber: string | null;
  eligibilityWaiver: string | null;
  inQpv: boolean | null;
  inFrr: boolean | null;
};

export type ParticipantTeam = {
  number: number | null;
  name: string;
  /** Libellé de la catégorie. */
  category: string;
  status: TeamStatus;
  organization: string;
  referentName: string | null;
  referentEmail: string | null;
  referentPhone: string | null;
  registeredVia: string;
  /** Horodatage ISO de l'attestation d'autorisation parentale. */
  consentAttestedAt: string | null;
  players: ParticipantPlayer[];
};

/** Une ligne par jeune d'une équipe qualifiée (colonnes imposées, `QUALIFIED_COLUMNS`). */
export type QualifiedPlayerRow = Pick<
  ParticipantPlayer,
  "lastName" | "firstName" | "birthDate" | "streetNumber" | "street" | "postalCode" | "city" | "affiliation" | "licenceNumber"
> & { category: string; team: string };

export const QUALIFIED_COLUMNS = [
  "Catégorie",
  "Équipe",
  "Nom",
  "Prénom",
  "Date de naissance",
  "N°",
  "Voie",
  "Code postal",
  "Commune",
  "Licence / UFOPASS / TIPO",
  "N° de licence / UFOPASS",
] as const;

/** Colonnes lues (`teams` + `players`, droits du chargé) pour l'export Participants. */
export const PARTICIPANT_SELECT =
  "number, name, category_id, status, organization, referent_name, referent_email, referent_phone, registered_via, consent_attested_at, " +
  "players(last_name, first_name, birth_date, gender, street_number, street, postal_code, city, parental_consent, image_consent, affiliation, licence_number, eligibility_waiver, in_qpv, in_frr)";

const participantRowsSchema = z.array(
  z.object({
    number: z.number().nullable(),
    name: z.string(),
    category_id: z.string(),
    status: z.enum(["pending", "confirmed", "waitlisted", "rejected", "present", "forfeit"]),
    organization: z.string(),
    referent_name: z.string().nullable(),
    referent_email: z.string().nullable(),
    referent_phone: z.string().nullable(),
    registered_via: z.string(),
    consent_attested_at: z.string().nullable(),
    players: z.array(
      z.object({
        last_name: z.string(),
        first_name: z.string(),
        birth_date: z.string(),
        gender: z.enum(["F", "M", "X"]).nullable(),
        street_number: z.string().nullable(),
        street: z.string(),
        postal_code: z.string(),
        city: z.string(),
        parental_consent: z.boolean(),
        image_consent: z.boolean(),
        affiliation: z.enum(AFFILIATIONS),
        licence_number: z.string().nullable(),
        eligibility_waiver: z.string().nullable(),
        in_qpv: z.boolean().nullable(),
        in_frr: z.boolean().nullable(),
      }),
    ),
  }),
);

/** Lignes lues (`PARTICIPANT_SELECT`) en équipes de l'export ; null si leur forme est invalide. */
export function toParticipantTeams(data: unknown, categories: { id: string; label: string }[]): ParticipantTeam[] | null {
  const parsed = participantRowsSchema.safeParse(data);
  if (!parsed.success) return null;
  const labels = new Map(categories.map((c) => [c.id, c.label]));
  return parsed.data.map((t) => ({
    number: t.number,
    name: t.name,
    category: labels.get(t.category_id) ?? "",
    status: t.status,
    organization: t.organization,
    referentName: t.referent_name,
    referentEmail: t.referent_email,
    referentPhone: t.referent_phone,
    registeredVia: t.registered_via,
    consentAttestedAt: t.consent_attested_at,
    players: t.players.map((p) => ({
      lastName: p.last_name,
      firstName: p.first_name,
      birthDate: p.birth_date,
      gender: p.gender,
      streetNumber: p.street_number,
      street: p.street,
      postalCode: p.postal_code,
      city: p.city,
      parentalConsent: p.parental_consent,
      imageConsent: p.image_consent,
      affiliation: p.affiliation,
      licenceNumber: p.licence_number,
      eligibilityWaiver: p.eligibility_waiver,
      inQpv: p.in_qpv,
      inFrr: p.in_frr,
    })),
  }));
}

const MATCHES_SHEET = "Rencontres";
const INCOMPLETE = "Résultats incomplets";
const SHEET_MAX = 31;

/**
 * Nom de feuille valide et unique (comparaison sans casse) : caractères interdits `\ / ? * [ ] :`
 * retirés, apostrophes de bord retirées, 31 caractères au plus ; doublon suffixé « (2) », « (3) »….
 * Ajoute le nom retenu à `used`.
 */
export function sheetName(label: string, used: Set<string>): string {
  const base =
    label
      .replace(/[\\/?*[\]:]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^'+|'+$/g, "")
      .trim() || "Feuille";
  const taken = (n: string) => [...used].some((u) => u.toLowerCase() === n.toLowerCase());
  let name = base.slice(0, SHEET_MAX).trim();
  for (let i = 2; taken(name); i++) {
    const suffix = ` (${i})`;
    name = `${base.slice(0, SHEET_MAX - suffix.length).trim()}${suffix}`;
  }
  used.add(name);
  return name;
}

/** Ajoute des lignes ; chaque chaîne en cellule texte (aucune formule, même à la saisie). */
function addRows(sheet: ExcelJSType.Worksheet, rows: Cell[][]): void {
  for (const values of rows) {
    const row = sheet.addRow(values);
    values.forEach((v, i) => {
      if (typeof v === "string") row.getCell(i + 1).numFmt = "@";
    });
  }
}

/** Largeurs des colonnes : à fixer avant le titre (placement des logos). */
function setWidths(sheet: ExcelJSType.Worksheet, widths: number[]): void {
  widths.forEach((w, i) => {
    sheet.getColumn(i + 1).width = w;
  });
}

/** Ligne d'en-têtes de colonnes, habillée, volets figés dessous. */
function addHeader(sheet: ExcelJSType.Worksheet, labels: string[]): void {
  addRows(sheet, [labels]);
  const row = sheet.lastRow!;
  styleHeaderRow(row);
  sheet.views = [{ state: "frozen", ySplit: row.number }];
}

const frDate = (ymd: string) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}` : ymd);
const yesNo = (b: boolean | null) => (b === null ? null : b ? "Oui" : "Non");
/** Affiliation affichée (vide pour « Aucune ») et son numéro (licence ou UFOPASS seulement). */
const affiliationCell = (a: Affiliation): Cell => (a === "none" ? null : AFFILIATION_LABELS[a]);
const affiliationNumber = (a: Affiliation, n: string | null): Cell => (hasAffiliationNumber(a) ? n : null);
const GENDER: Record<string, string> = { F: "Féminin", M: "Masculin", X: "Autre" };
const VIA: Record<string, string> = {
  online: "En ligne",
  onsite: "Sur place",
  import: "Import",
  free_agents: "Joueur·ses seul·es",
};
const attested = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });

/** Place affichée : celle de la phase finale terminée (« 3e ex æquo » si partagée), sinon le rang. */
function place(r: ClosureUnit["finalRows"][number], isFinal: boolean): Cell {
  if (!isFinal || r.finalPlace === undefined) return r.rank;
  return r.tied ? placeLabel(r.finalPlace, true) : r.finalPlace;
}

function addUnitSheet(
  wb: ExcelJSType.Workbook,
  u: ClosureUnit,
  used: Set<string>,
  categories: Map<string, string>,
  brand: ExcelBrand | null,
): void {
  const sheet = wb.addWorksheet(sheetName(u.label, used));
  const isFinal = u.finalRows.some((r) => r.finalPlace !== undefined);
  setWidths(sheet, [12, 36, 9, 6, 6, 6, 8]);
  addBrandTitle(wb, sheet, brand, u.label);
  if (!u.complete) addRows(sheet, [[INCOMPLETE]]);
  addHeader(sheet, ["Place", "Équipe", "Points", "V", "N", "D", "Bonus"]);
  addRows(
    sheet,
    u.finalRows.length === 0
      ? [["Aucune équipe classée."]]
      : u.finalRows.map((r) => [
          place(r, isFinal),
          closureTeamLabel(r.name, { categoryId: r.categoryId, unitCategoryIds: u.categoryIds, categories, forfeit: r.forfeit }),
          r.points, r.wins, r.draws, r.losses, r.bonus]),
  );
}

function matchRound(m: ClosureMatch): Cell {
  return m.phase === "final" ? (m.label ?? m.round) : (m.round ?? m.label);
}

function addMatchesSheet(wb: ExcelJSType.Workbook, matches: ClosureMatch[], brand: ExcelBrand | null): void {
  const sheet = wb.addWorksheet(MATCHES_SHEET);
  const width = Math.max(2, ...matches.map((m) => m.teams.length));
  const teamCols = Array.from({ length: width }, (_, i) => [`Équipe ${i + 1}`, `Score ${i + 1}`]).flat();
  setWidths(sheet, [14, 22, 16, 22, ...Array.from({ length: width }, () => [28, 8]).flat(), 28]);
  addBrandTitle(wb, sheet, brand, MATCHES_SHEET);
  addHeader(sheet, ["Phase", "Groupe", "Tour", "Atelier", ...teamCols, "Forfait"]);
  addRows(
    sheet,
    matches.map((m) => {
      const teams = Array.from({ length: width }, (_, i) => {
        const t = m.teams[i];
        return t ? [t.name, t.score] : [null, null];
      }).flat();
      const forfeits = m.teams.filter((t) => t.forfeit).map((t) => t.name);
      return [
        m.phase === "final" ? "Phase finale" : "Préliminaire",
        m.group,
        matchRound(m),
        m.workshop,
        ...teams,
        forfeits.length > 0 ? forfeits.join(", ") : null,
      ];
    }),
  );
}

/**
 * Résultats : une feuille par catégorie / groupe (classement final ; équipes forfait signalées,
 * catégorie précisée dans un groupe fusionné), puis « Rencontres ».
 */
export async function resultsWorkbook(
  closure: Closure,
  options: { categories?: { id: string; label: string }[]; excel?: ExcelJS } = {},
  brand: ExcelBrand | null = null,
): Promise<ExcelJSType.Workbook> {
  const ExcelJS = options.excel ?? (await loadExcelJs());
  const categories = new Map((options.categories ?? []).map((c) => [c.id, c.label]));
  const wb = new ExcelJS.Workbook();
  wb.creator = "UFO Street League";
  // « Rencontres » réservé : une unité de ce nom prend « Rencontres (2) ».
  const used = new Set([MATCHES_SHEET]);
  for (const u of closure.units) addUnitSheet(wb, u, used, categories, brand);
  addMatchesSheet(wb, closure.matches, brand);
  return wb;
}

const PARTICIPANT_COLUMNS: [string, number][] = [
  ["N° d'équipe", 8],
  ["Équipe", 28],
  ["Catégorie", 18],
  ["Statut", 12],
  ["Structure", 24],
  ["Référent·e", 22],
  ["E-mail du référent·e", 28],
  ["Téléphone du référent·e", 18],
  ["Inscription", 16],
  ["Attestation d'autorisation parentale", 20],
  ["Nom", 20],
  ["Prénom", 18],
  ["Date de naissance", 14],
  ["Genre", 10],
  ["N°", 6],
  ["Voie", 28],
  ["Code postal", 10],
  ["Commune", 20],
  ["Autorisation parentale", 12],
  ["Droit à l'image", 12],
  ["Licence / UFOPASS / TIPO", 12],
  ["N° de licence / UFOPASS", 18],
  ["Dérogation d'éligibilité", 28],
  ["Quartier prioritaire (QPV)", 12],
  ["Commune FRR", 12],
];

/**
 * Participant·es : équipes confirmées, présentes ou forfait (les autres sont écartées ici aussi),
 * une ligne par joueur·se avec ses données d'inscription ; une équipe sans joueur·se garde une ligne.
 */
export async function participantsWorkbook(
  teams: ParticipantTeam[],
  excel?: ExcelJS,
  brand: ExcelBrand | null = null,
): Promise<ExcelJSType.Workbook> {
  const ExcelJS = excel ?? (await loadExcelJs());
  const wb = new ExcelJS.Workbook();
  wb.creator = "UFO Street League";
  const sheet = wb.addWorksheet("Participants");
  setWidths(sheet, PARTICIPANT_COLUMNS.map(([, w]) => w));
  addBrandTitle(wb, sheet, brand, "Participants");
  addHeader(sheet, PARTICIPANT_COLUMNS.map(([label]) => label));
  const rows: Cell[][] = [];
  for (const t of teams.filter((t) => PARTICIPATING_STATUSES.includes(t.status))) {
    const team: Cell[] = [
      t.number,
      t.name,
      t.category,
      teamStatusLabel(t.status),
      t.organization || null,
      t.referentName,
      t.referentEmail,
      t.referentPhone,
      VIA[t.registeredVia] ?? t.registeredVia,
      t.consentAttestedAt ? attested.format(new Date(t.consentAttestedAt)) : null,
    ];
    if (t.players.length === 0) rows.push(team);
    for (const p of t.players) {
      rows.push([
        ...team,
        p.lastName,
        p.firstName,
        frDate(p.birthDate),
        p.gender ? GENDER[p.gender] : null,
        p.streetNumber,
        p.street,
        p.postalCode,
        p.city,
        yesNo(p.parentalConsent),
        yesNo(p.imageConsent),
        affiliationCell(p.affiliation),
        affiliationNumber(p.affiliation, p.licenceNumber),
        p.eligibilityWaiver,
        yesNo(p.inQpv),
        yesNo(p.inFrr),
      ]);
    }
  }
  addRows(sheet, rows);
  return wb;
}

/** Qualifiées : une ligne par jeune des équipes confirmées, colonnes `QUALIFIED_COLUMNS`. */
export async function qualifiedWorkbook(
  rows: QualifiedPlayerRow[],
  excel?: ExcelJS,
  brand: ExcelBrand | null = null,
): Promise<ExcelJSType.Workbook> {
  const ExcelJS = excel ?? (await loadExcelJs());
  const wb = new ExcelJS.Workbook();
  wb.creator = "UFO Street League";
  const sheet = wb.addWorksheet("Qualifiées");
  setWidths(sheet, [18, 28, 20, 18, 14, 6, 28, 10, 20, 12, 18]);
  addBrandTitle(wb, sheet, brand, "Qualifiées");
  addHeader(sheet, [...QUALIFIED_COLUMNS]);
  addRows(
    sheet,
    rows.map((r) => [
      r.category,
      r.team,
      r.lastName,
      r.firstName,
      frDate(r.birthDate),
      r.streetNumber,
      r.street,
      r.postalCode,
      r.city,
      affiliationCell(r.affiliation),
      affiliationNumber(r.affiliation, r.licenceNumber),
    ]),
  );
  return wb;
}

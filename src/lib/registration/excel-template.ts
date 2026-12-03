import { z } from "zod";

/** Colonnes du modèle Excel : une ligne par joueur·se, colonnes équipe répétées sur chaque ligne. */
export type TemplateColumn = {
  key: string;
  /** En-tête exact de la colonne (comparé après suppression des espaces de bord). */
  header: string;
  group: "team" | "player";
  required: boolean;
  /** Colonne lue comme du texte (zéros initiaux conservés : code postal, téléphone, licence). */
  text: boolean;
  /** Liste déroulante fixe ; `categories` = catégories du tournoi. */
  list?: readonly string[] | "categories";
  width: number;
};

export const YES_NO = ["oui", "non"] as const;
export const GENDER_LIST = ["F", "M", "X"] as const;
export const AFFILIATION_LIST = ["licence", "ufopass", "aucune"] as const;

export const TEMPLATE_COLUMNS: readonly TemplateColumn[] = [
  { key: "teamName", header: "Nom de l'équipe", group: "team", required: true, text: true, width: 24 },
  { key: "category", header: "Catégorie", group: "team", required: true, text: true, list: "categories", width: 20 },
  { key: "organization", header: "Structure", group: "team", required: false, text: true, width: 24 },
  { key: "referentName", header: "Référent·e nom", group: "team", required: true, text: true, width: 24 },
  { key: "referentEmail", header: "Référent·e e-mail", group: "team", required: true, text: true, width: 28 },
  { key: "referentPhone", header: "Référent·e téléphone", group: "team", required: false, text: true, width: 18 },
  { key: "lastName", header: "Nom", group: "player", required: true, text: true, width: 20 },
  { key: "firstName", header: "Prénom", group: "player", required: true, text: true, width: 20 },
  { key: "birthDate", header: "Date de naissance (JJ/MM/AAAA)", group: "player", required: true, text: true, width: 18 },
  { key: "gender", header: "Genre (F/M/X)", group: "player", required: false, text: true, list: GENDER_LIST, width: 12 },
  { key: "streetNumber", header: "N°", group: "player", required: false, text: true, width: 8 },
  { key: "street", header: "Voie", group: "player", required: true, text: true, width: 30 },
  { key: "postalCode", header: "Code postal", group: "player", required: true, text: true, width: 12 },
  { key: "city", header: "Ville", group: "player", required: true, text: true, width: 20 },
  { key: "parentalConsent", header: "Autorisation parentale (oui/non)", group: "player", required: false, text: true, list: YES_NO, width: 18 },
  { key: "imageConsent", header: "Droit à l'image (oui/non)", group: "player", required: false, text: true, list: YES_NO, width: 16 },
  { key: "affiliation", header: "Affiliation (licence/ufopass/aucune)", group: "player", required: false, text: true, list: AFFILIATION_LIST, width: 20 },
  { key: "licenceNumber", header: "N° de licence", group: "player", required: false, text: true, width: 16 },
];

/** Lignes validées par liste déroulante dans le modèle (même plafond que la lecture). */
export const MAX_IMPORT_ROWS = 2000;
export const TEMPLATE_VALIDATED_ROWS = MAX_IMPORT_ROWS;
export const MAX_IMPORT_TEAMS = 200;

export const TEMPLATE_SHEET = "Équipes";
export const INSTRUCTIONS_SHEET = "Consignes";
export const LISTS_SHEET = "Listes";

/** Feuille « Équipes » du modèle : l'en-tête seulement, jamais de données. */
export function blankTemplateRows(): string[][] {
  return [TEMPLATE_COLUMNS.map((c) => c.header)];
}

/** Texte de la feuille « Consignes » (une ligne par élément). */
export const TEMPLATE_INSTRUCTIONS: readonly string[] = [
  "Modèle d'inscription d'équipes UFOSTREET",
  "",
  "Remplissez la feuille « Équipes » : une ligne par joueur·se.",
  "Les informations de l'équipe (nom, catégorie, structure, référent·e) sont répétées sur chaque ligne d'une même équipe.",
  "Ne modifiez ni l'ordre ni le nom des colonnes ; ne supprimez pas la ligne d'en-tête.",
  "Les dates de naissance s'écrivent JJ/MM/AAAA (par exemple 14/03/2011).",
  "Catégorie, genre, autorisation parentale, droit à l'image et affiliation se choisissent dans la liste déroulante.",
  "Genre : F, M ou X (facultatif).",
  "Pour les joueur·ses mineur·es le premier jour du tournoi, l'autorisation parentale doit être « oui ».",
  "Affiliation : licence (indiquez le numéro de licence), ufopass ou aucune.",
  "Colonnes obligatoires : " +
    TEMPLATE_COLUMNS.filter((c) => c.required)
      .map((c) => c.header)
      .join(", ") +
    ".",
  "Le nombre de joueur·ses par équipe doit respecter les limites du tournoi.",
  "Tout est vérifié avant l'enregistrement : si une équipe est refusée, aucune équipe n'est créée.",
  "Au plus 200 équipes et 2 000 lignes par fichier.",
];

export type ImportPlayer = {
  lastName: string;
  firstName: string;
  birthDate: string;
  gender: "" | "F" | "M" | "X";
  streetNumber: string;
  street: string;
  postalCode: string;
  city: string;
  parentalConsent: boolean;
  imageConsent: boolean;
  affiliation: "none" | "ufopass" | "licence";
  licenceNumber: string;
  /** Renseignés par la localisation de l'adresse (navigateur) ; absents si l'adresse n'a pas été trouvée. */
  longitude?: number;
  latitude?: number;
  inseeCode?: string;
  banId?: string;
};

export type ImportTeam = {
  name: string;
  categoryId: string;
  organization: string;
  referentName: string;
  referentEmail: string;
  referentPhone: string;
  players: ImportPlayer[];
};

export type ParseResult = { teams: ImportTeam[]; errors: { row: number; message: string; global?: boolean }[] };

/** Forme attendue côté serveur (le client n'est pas digne de confiance). */
export const importTeamsSchema = z
  .array(
    z.object({
      name: z.string(),
      categoryId: z.string(),
      organization: z.string(),
      referentName: z.string(),
      referentEmail: z.string(),
      referentPhone: z.string(),
      players: z.array(
        z.object({
          lastName: z.string(),
          firstName: z.string(),
          birthDate: z.string(),
          gender: z.enum(["", "F", "M", "X"]),
          streetNumber: z.string(),
          street: z.string(),
          postalCode: z.string(),
          city: z.string(),
          parentalConsent: z.boolean(),
          imageConsent: z.boolean(),
          affiliation: z.enum(["none", "ufopass", "licence"]),
          licenceNumber: z.string(),
          longitude: z.number().optional(),
          latitude: z.number().optional(),
          inseeCode: z.string().optional(),
          banId: z.string().max(100).optional(),
        }),
      ),
    }),
  )
  .max(MAX_IMPORT_TEAMS);

const pad = (n: number, w: number) => String(n).padStart(w, "0");

function isoFromParts(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;
}

/** Numéro de série Excel (système 1900) ou texte JJ/MM/AAAA → AAAA-MM-JJ ; null si invalide. */
export function parseTemplateDate(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 1 || value > 100000) return null;
    // Jour 1 = 01/01/1900 ; l'ancre 30/12/1899 absorbe le faux 29/02/1900 d'Excel.
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000);
    return date.toISOString().slice(0, 10);
  }
  if (typeof value === "string") {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(value.trim());
    return m ? isoFromParts(Number(m[3]), Number(m[2]), Number(m[1])) : null;
  }
  return null;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

const norm = (s: string) => s.trim().toLowerCase();

type Category = { id: string; label: string };

/**
 * Lit les lignes du modèle (la première ligne est l'en-tête) : regroupe par nom d'équipe,
 * convertit les dates, signale les erreurs par ligne (numéro de ligne Excel, en-tête = 1).
 * Pur : aucune dépendance à exceljs.
 */
export function parseTemplateRows(rows: unknown[][], categories: Category[]): ParseResult {
  const errors: ParseResult["errors"] = [];
  const header = (rows[0] ?? []).map(cellText);
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    if (!index.has(h)) index.set(h, i);
  });
  const missing = TEMPLATE_COLUMNS.filter((c) => !index.has(c.header)).map((c) => c.header);
  if (missing.length > 0) {
    return { teams: [], errors: [{ row: 1, global: true, message: `Colonnes manquantes : ${missing.join(", ")}.` }] };
  }
  const col = (key: string) => index.get(TEMPLATE_COLUMNS.find((c) => c.key === key)!.header)!;
  const get = (row: unknown[], key: string): unknown => row[col(key)];
  const text = (row: unknown[], key: string) => cellText(get(row, key));

  const dataRows = rows
    .slice(1)
    .map((cells, i) => ({ cells, line: i + 2 }))
    .filter(({ cells }) => cells.some((c) => cellText(c) !== ""));
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      teams: [],
      errors: [{ row: 1, global: true, message: `Le fichier contient ${dataRows.length} lignes : le maximum est ${MAX_IMPORT_ROWS}.` }],
    };
  }

  const byLabel = new Map(categories.map((c) => [norm(c.label), c.id]));
  const teams = new Map<string, ImportTeam>();

  const yesNo = (row: unknown[], key: string, line: number, label: string): boolean => {
    const v = norm(text(row, key));
    if (v === "" || v === "non") return false;
    if (v === "oui") return true;
    errors.push({ row: line, message: `${label} : « oui » ou « non » attendu.` });
    return false;
  };

  for (const { cells: row, line } of dataRows) {
    const name = text(row, "teamName");
    if (name === "") {
      errors.push({ row: line, message: "Nom de l'équipe manquant." });
      continue;
    }
    const categoryLabel = text(row, "category");
    const categoryId = byLabel.get(norm(categoryLabel));
    // Catégorie vide sur une ligne suivante : reprise de la première ligne de l'équipe.
    if (categoryId === undefined && (categoryLabel !== "" || !teams.has(norm(name)))) {
      errors.push({
        row: line,
        message: categoryLabel === "" ? "Catégorie manquante." : `Catégorie inconnue : « ${categoryLabel} ».`,
      });
    }

    const key = norm(name);
    const known = teams.get(key);
    const team: ImportTeam = known ?? {
      name,
      categoryId: categoryId ?? "",
      organization: text(row, "organization"),
      referentName: text(row, "referentName"),
      referentEmail: text(row, "referentEmail"),
      referentPhone: text(row, "referentPhone"),
      players: [],
    };
    if (known) {
      // Les colonnes équipe doivent être identiques sur chaque ligne (vide = repris de la première).
      const sameOrBlank = (value: string, first: string) => value === "" || norm(value) === norm(first);
      const firstCategory = categories.find((c) => c.id === known.categoryId)?.label ?? "";
      if (
        !sameOrBlank(categoryLabel, firstCategory) ||
        !sameOrBlank(text(row, "organization"), known.organization) ||
        !sameOrBlank(text(row, "referentName"), known.referentName) ||
        !sameOrBlank(text(row, "referentEmail"), known.referentEmail) ||
        !sameOrBlank(text(row, "referentPhone"), known.referentPhone)
      ) {
        errors.push({ row: line, message: `Les informations de l'équipe « ${name} » diffèrent de celles de sa première ligne.` });
      }
    }

    for (const c of TEMPLATE_COLUMNS) {
      if (c.group === "player" && c.required && c.key !== "birthDate" && text(row, c.key) === "") {
        errors.push({ row: line, message: `${c.header} manquant.` });
      }
    }
    if (!known) {
      for (const c of TEMPLATE_COLUMNS) {
        if (c.group === "team" && c.required && !["teamName", "category"].includes(c.key) && text(row, c.key) === "") {
          errors.push({ row: line, message: `${c.header} manquant.` });
        }
      }
    }

    const birthRaw = get(row, "birthDate");
    const birthDate = parseTemplateDate(birthRaw);
    if (birthDate === null) {
      errors.push({
        row: line,
        message: cellText(birthRaw) === "" ? "Date de naissance manquante." : "Date de naissance invalide (JJ/MM/AAAA attendu).",
      });
    }

    const genderRaw = text(row, "gender").toUpperCase();
    if (genderRaw !== "" && !(GENDER_LIST as readonly string[]).includes(genderRaw)) {
      errors.push({ row: line, message: "Genre : F, M ou X attendu." });
    }

    const affiliationRaw = norm(text(row, "affiliation"));
    let affiliation: ImportPlayer["affiliation"] = "none";
    if (affiliationRaw === "licence" || affiliationRaw === "ufopass") affiliation = affiliationRaw;
    else if (affiliationRaw !== "" && affiliationRaw !== "aucune") {
      errors.push({ row: line, message: "Affiliation : licence, ufopass ou aucune attendu." });
    }

    let postalCode = text(row, "postalCode");
    if (/^\d{4}$/.test(postalCode)) postalCode = `0${postalCode}`; // zéro initial perdu par Excel

    const parentalConsent = yesNo(row, "parentalConsent", line, "Autorisation parentale");
    const imageConsent = yesNo(row, "imageConsent", line, "Droit à l'image");

    team.players.push({
      lastName: text(row, "lastName"),
      firstName: text(row, "firstName"),
      birthDate: birthDate ?? "",
      gender: (genderRaw === "F" || genderRaw === "M" || genderRaw === "X" ? genderRaw : "") as ImportPlayer["gender"],
      streetNumber: text(row, "streetNumber"),
      street: text(row, "street"),
      postalCode,
      city: text(row, "city"),
      parentalConsent,
      imageConsent,
      affiliation,
      licenceNumber: text(row, "licenceNumber"),
    });
    if (!known) teams.set(key, team);
  }

  return { teams: [...teams.values()], errors };
}

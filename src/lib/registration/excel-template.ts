import { z } from "zod";
import { AFFILIATIONS, hasAffiliationNumber, type Affiliation } from "@/lib/registration/forms";

/** Colonnes du modèle Excel : une ligne par joueur·se, colonnes équipe répétées sur chaque ligne. */
export type TemplateColumn = {
  key: string;
  /**
   * En-tête exact de la colonne, sans l'astérisque des colonnes obligatoires (comparé après
   * suppression des espaces de bord et d'un « * » final).
   */
  header: string;
  /** En-têtes des versions précédentes du modèle, toujours acceptés à la lecture. */
  legacyHeaders?: readonly string[];
  /** Colonne absente des anciens modèles : son absence n'est pas une erreur. */
  optionalColumn?: boolean;
  group: "team" | "player";
  required: boolean;
  /** Colonne lue comme du texte (zéros initiaux conservés : code postal, licence). */
  text: boolean;
  /** Liste déroulante fixe ; `categories` = catégories du tournoi. */
  list?: readonly string[] | "categories";
  width: number;
};

export const YES_NO = ["oui", "non"] as const;
export const GENDER_LIST = ["F", "M", "X"] as const;
export const AFFILIATION_LIST = ["Licence", "UFOPASS", "TIPO", "Aucune"] as const;

export const TEMPLATE_COLUMNS: readonly TemplateColumn[] = [
  {
    key: "teamName",
    header: "Équipe : nom",
    legacyHeaders: ["Nom de l'équipe"],
    group: "team",
    required: true,
    text: true,
    width: 24,
  },
  {
    key: "category",
    header: "Équipe : catégorie",
    legacyHeaders: ["Catégorie"],
    group: "team",
    required: true,
    text: true,
    list: "categories",
    width: 20,
  },
  {
    key: "organization",
    header: "Équipe : structure",
    legacyHeaders: ["Structure"],
    group: "team",
    required: false,
    text: true,
    width: 24,
  },
  {
    key: "referentName",
    header: "Référent·e : nom",
    legacyHeaders: ["Référent·e nom"],
    group: "team",
    required: true,
    text: true,
    width: 20,
  },
  {
    key: "referentFirstName",
    header: "Référent·e : prénom",
    optionalColumn: true,
    group: "team",
    required: true,
    text: true,
    width: 20,
  },
  {
    key: "referentEmail",
    header: "Référent·e : e-mail",
    legacyHeaders: ["Référent·e e-mail"],
    group: "team",
    required: true,
    text: true,
    width: 28,
  },
  // Pas de format texte : un numéro saisi en chiffres s'affiche « 06 12 34 56 78 » (format de nombre dédié).
  {
    key: "referentPhone",
    header: "Référent·e : téléphone",
    legacyHeaders: ["Référent·e téléphone"],
    group: "team",
    required: false,
    text: false,
    width: 18,
  },
  {
    key: "lastName",
    header: "Joueur·se : nom",
    legacyHeaders: ["Nom"],
    group: "player",
    required: true,
    text: true,
    width: 20,
  },
  {
    key: "firstName",
    header: "Joueur·se : prénom",
    legacyHeaders: ["Prénom"],
    group: "player",
    required: true,
    text: true,
    width: 20,
  },
  {
    key: "birthDate",
    header: "Joueur·se : date de naissance (JJ/MM/AAAA)",
    legacyHeaders: ["Date de naissance (JJ/MM/AAAA)"],
    group: "player",
    required: true,
    text: true,
    width: 22,
  },
  {
    key: "gender",
    header: "Joueur·se : genre (F/M/X)",
    legacyHeaders: ["Genre (F/M/X)"],
    group: "player",
    required: false,
    text: true,
    list: GENDER_LIST,
    width: 14,
  },
  {
    key: "streetNumber",
    header: "Joueur·se : n° de rue",
    legacyHeaders: ["N°"],
    group: "player",
    required: false,
    text: true,
    width: 10,
  },
  {
    key: "street",
    header: "Joueur·se : voie (rue, avenue…)",
    legacyHeaders: ["Voie"],
    group: "player",
    required: true,
    text: true,
    width: 30,
  },
  {
    key: "postalCode",
    header: "Joueur·se : code postal",
    legacyHeaders: ["Code postal"],
    group: "player",
    required: true,
    text: true,
    width: 14,
  },
  {
    key: "city",
    header: "Joueur·se : ville",
    legacyHeaders: ["Ville"],
    group: "player",
    required: true,
    text: true,
    width: 20,
  },
  {
    key: "parentalConsent",
    header: "Joueur·se : autorisation parentale (oui/non)",
    legacyHeaders: ["Autorisation parentale (oui/non)"],
    group: "player",
    required: false,
    text: true,
    list: YES_NO,
    width: 20,
  },
  {
    key: "imageConsent",
    header: "Joueur·se : droit à l'image (oui/non)",
    legacyHeaders: ["Droit à l'image (oui/non)"],
    group: "player",
    required: false,
    text: true,
    list: YES_NO,
    width: 18,
  },
  {
    key: "affiliation",
    header: "Joueur·se : affiliation (Licence/UFOPASS/TIPO/Aucune)",
    legacyHeaders: ["Affiliation (licence/ufopass/aucune)", "Joueur·se : affiliation (licence/ufopass/aucune)"],
    group: "player",
    required: false,
    text: true,
    list: AFFILIATION_LIST,
    width: 22,
  },
  {
    key: "licenceNumber",
    header: "Joueur·se : n° de licence",
    legacyHeaders: ["N° de licence"],
    group: "player",
    required: false,
    text: true,
    width: 18,
  },
];

/** En-tête affiché dans le modèle : « * » final pour les colonnes obligatoires. */
export const displayHeader = (c: TemplateColumn) => (c.required ? `${c.header} *` : c.header);

/** Bandeau de la première ligne du modèle, au-dessus des en-têtes. */
export const GROUP_BANNERS = {
  team: "ÉQUIPE : à recopier sur chaque ligne d'une même équipe",
  player: "JOUEUR·SE : une ligne par joueur·se",
} as const;

/** Numéro de téléphone saisi en chiffres : affiché « 06 12 34 56 78 » sans perdre le zéro initial. */
export const PHONE_NUMBER_FORMAT = "0# ## ## ## ##";

/** Lignes validées par liste déroulante dans le modèle (même plafond que la lecture). */
export const MAX_IMPORT_ROWS = 2000;
export const TEMPLATE_VALIDATED_ROWS = MAX_IMPORT_ROWS;
export const MAX_IMPORT_TEAMS = 200;

export const TEMPLATE_SHEET = "Équipes";
export const INSTRUCTIONS_SHEET = "Consignes";
export const LISTS_SHEET = "Listes";

/** Feuille « Équipes » du modèle : bandeau et en-têtes seulement, jamais de données. */
export function blankTemplateRows(): string[][] {
  const banner = TEMPLATE_COLUMNS.map((c, i) =>
    i === 0 || TEMPLATE_COLUMNS[i - 1].group !== c.group ? GROUP_BANNERS[c.group] : "",
  );
  return [banner, TEMPLATE_COLUMNS.map(displayHeader)];
}

/** Texte de la feuille « Consignes » (une ligne par élément). */
export const TEMPLATE_INSTRUCTIONS: readonly string[] = [
  "Modèle d'inscription d'équipes UFOSTREET",
  "",
  "Remplissez la feuille « Équipes » : une ligne par joueur·se.",
  "Colonnes orange (Équipe, Référent·e) : informations de l'équipe, recopiées sur chaque ligne d'une même équipe.",
  "Colonnes bleues (Joueur·se) : informations du ou de la joueur·se de la ligne.",
  "Plusieurs équipes dans un même fichier : écrivez-les les unes à la suite des autres. Une nouvelle équipe commence dès que le nom d'équipe change ; un trait la sépare de la précédente.",
  "Exemple : 3 lignes « Les Lions » (3 joueur·ses) puis 4 lignes « Les Ours » (4 joueur·ses) = 2 équipes.",
  "Les colonnes marquées * sont obligatoires ; une case obligatoire oubliée se colore en rouge.",
  "Téléphone du ou de la référent·e : tapez les 10 chiffres (0612345678), ils s'affichent 06 12 34 56 78.",
  "Ne modifiez ni l'ordre ni le nom des colonnes ; ne supprimez pas les deux premières lignes.",
  "Les dates de naissance s'écrivent JJ/MM/AAAA (par exemple 14/03/2011).",
  "Catégorie, genre, autorisation parentale, droit à l'image et affiliation se choisissent dans la liste déroulante.",
  "Genre : F, M ou X (facultatif).",
  "Pour les joueur·ses mineur·es le premier jour du tournoi, l'autorisation parentale doit être « oui ».",
  "Affiliation : Licence (indiquez le numéro de licence), UFOPASS, TIPO (sans numéro) ou Aucune.",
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
  affiliation: Affiliation;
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

export type ParseResult = {
  teams: ImportTeam[];
  errors: { row: number; message: string; global?: boolean }[];
};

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
          affiliation: z.enum(AFFILIATIONS),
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

/**
 * Téléphone lu dans une cellule : un numéro saisi en chiffres est stocké par Excel comme un
 * nombre (zéro initial perdu) ; 9 chiffres → zéro initial restitué.
 */
function phoneText(value: unknown): string {
  const raw = cellText(value);
  return typeof value === "number" && /^\d{9}$/.test(raw) ? `0${raw}` : raw;
}

const norm = (s: string) => s.trim().toLowerCase();

type Category = { id: string; label: string };

/** En-tête lu : espaces de bord et « * » final (colonne obligatoire) retirés. */
const headerText = (value: unknown) =>
  cellText(value)
    .replace(/\s*\*$/, "")
    .trim();

/** Lignes examinées pour trouver la ligne d'en-tête (le bandeau la précède dans le modèle). */
const HEADER_SEARCH_ROWS = 5;

const acceptedHeaders = (c: TemplateColumn) => [c.header, ...(c.legacyHeaders ?? [])];

/**
 * Lit les lignes du modèle : trouve la ligne d'en-tête (modèle actuel ou ancien), regroupe par
 * nom d'équipe, convertit les dates, signale les erreurs par ligne (numéro de ligne Excel).
 * Pur : aucune dépendance à exceljs.
 */
export function parseTemplateRows(rows: unknown[][], categories: Category[]): ParseResult {
  const errors: ParseResult["errors"] = [];
  const teamNameHeaders = acceptedHeaders(TEMPLATE_COLUMNS[0]);
  let headerRow = rows
    .slice(0, HEADER_SEARCH_ROWS)
    .findIndex((r) => (r ?? []).some((cell) => teamNameHeaders.includes(headerText(cell))));
  if (headerRow < 0) headerRow = 0;
  const header = (rows[headerRow] ?? []).map(headerText);
  const index = new Map<string, number>();
  header.forEach((h, i) => {
    if (!index.has(h)) index.set(h, i);
  });
  const position = new Map<string, number>();
  const missing: string[] = [];
  for (const c of TEMPLATE_COLUMNS) {
    const found = acceptedHeaders(c).find((h) => index.has(h));
    if (found !== undefined) position.set(c.key, index.get(found)!);
    else if (!c.optionalColumn) missing.push(c.header);
  }
  if (missing.length > 0) {
    return {
      teams: [],
      errors: [
        {
          row: headerRow + 1,
          global: true,
          message: `Colonnes manquantes : ${missing.join(", ")}.`,
        },
      ],
    };
  }
  const has = (key: string) => position.has(key);
  const get = (row: unknown[], key: string): unknown => (has(key) ? row[position.get(key)!] : undefined);
  const text = (row: unknown[], key: string) => cellText(get(row, key));

  const dataRows = rows
    .slice(headerRow + 1)
    .map((cells, i) => ({ cells: cells ?? [], line: headerRow + i + 2 }))
    .filter(({ cells }) => cells.some((c) => cellText(c) !== ""));
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      teams: [],
      errors: [
        {
          row: 1,
          global: true,
          message: `Le fichier contient ${dataRows.length} lignes : le maximum est ${MAX_IMPORT_ROWS}.`,
        },
      ],
    };
  }

  const byLabel = new Map(categories.map((c) => [norm(c.label), c.id]));
  const teams = new Map<string, ImportTeam>();
  /** Nom et prénom du ou de la référent·e tels que saisis sur la première ligne de l'équipe. */
  const referents = new Map<string, { lastName: string; firstName: string }>();

  const yesNo = (row: unknown[], key: string, line: number, label: string): boolean => {
    const v = norm(text(row, key));
    if (v === "" || v === "non") return false;
    if (v === "oui") return true;
    errors.push({
      row: line,
      message: `${label} : « oui » ou « non » attendu.`,
    });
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
    const referentPhone = phoneText(get(row, "referentPhone"));
    const team: ImportTeam = known ?? {
      name,
      categoryId: categoryId ?? "",
      organization: text(row, "organization"),
      referentName: [text(row, "referentFirstName"), text(row, "referentName")].filter((v) => v !== "").join(" "),
      referentEmail: text(row, "referentEmail"),
      referentPhone,
      players: [],
    };
    if (!known)
      referents.set(key, {
        lastName: text(row, "referentName"),
        firstName: text(row, "referentFirstName"),
      });
    if (known) {
      // Les colonnes équipe doivent être identiques sur chaque ligne (vide = repris de la première).
      const sameOrBlank = (value: string, first: string) => value === "" || norm(value) === norm(first);
      const firstCategory = categories.find((c) => c.id === known.categoryId)?.label ?? "";
      if (
        !sameOrBlank(categoryLabel, firstCategory) ||
        !sameOrBlank(text(row, "organization"), known.organization) ||
        !sameOrBlank(text(row, "referentName"), referents.get(key)!.lastName) ||
        !sameOrBlank(text(row, "referentFirstName"), referents.get(key)!.firstName) ||
        !sameOrBlank(text(row, "referentEmail"), known.referentEmail) ||
        !sameOrBlank(referentPhone, known.referentPhone)
      ) {
        errors.push({
          row: line,
          message: `Les informations de l'équipe « ${name} » diffèrent de celles de sa première ligne.`,
        });
      }
    }

    for (const c of TEMPLATE_COLUMNS) {
      if (c.group === "player" && c.required && c.key !== "birthDate" && text(row, c.key) === "") {
        errors.push({ row: line, message: `${c.header} manquant.` });
      }
    }
    if (!known) {
      for (const c of TEMPLATE_COLUMNS) {
        if (
          c.group === "team" &&
          c.required &&
          has(c.key) &&
          !["teamName", "category"].includes(c.key) &&
          text(row, c.key) === ""
        ) {
          errors.push({ row: line, message: `${c.header} manquant.` });
        }
      }
    }

    const birthRaw = get(row, "birthDate");
    const birthDate = parseTemplateDate(birthRaw);
    if (birthDate === null) {
      errors.push({
        row: line,
        message:
          cellText(birthRaw) === ""
            ? "Date de naissance manquante."
            : "Date de naissance invalide (JJ/MM/AAAA attendu).",
      });
    }

    const genderRaw = text(row, "gender").toUpperCase();
    if (genderRaw !== "" && !(GENDER_LIST as readonly string[]).includes(genderRaw)) {
      errors.push({ row: line, message: "Genre : F, M ou X attendu." });
    }

    const affiliationRaw = norm(text(row, "affiliation"));
    let affiliation: ImportPlayer["affiliation"] = "none";
    if (affiliationRaw === "licence" || affiliationRaw === "ufopass" || affiliationRaw === "tipo") affiliation = affiliationRaw;
    else if (affiliationRaw !== "" && affiliationRaw !== "aucune") {
      errors.push({
        row: line,
        message: "Affiliation : Licence, UFOPASS, TIPO ou Aucune attendu.",
      });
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
      // TIPO et « Aucune » n'ont pas de numéro.
      licenceNumber: hasAffiliationNumber(affiliation) ? text(row, "licenceNumber") : "",
    });
    if (!known) teams.set(key, team);
  }

  return { teams: [...teams.values()], errors };
}

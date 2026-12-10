/**
 * Fiche d'inscription papier VIERGE : équipe, référent·e, tableau de joueur·ses
 * (autant de lignes que le maximum du tournoi, colonnes du modèle Excel) et
 * attestation d'autorisation parentale. A4 paysage. Aucune donnée pré-remplie.
 */
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import type { RegistrationRules } from "@/lib/registration/forms";
import { TEMPLATE_COLUMNS, type TemplateColumn } from "@/lib/registration/excel-template";
import { baseDoc, type PdfTournament } from "./common";

export type RegistrationFormInput = {
  tournament: PdfTournament;
  categories: string[];
  rules: RegistrationRules;
};

const BOX = 10;
const PREFIX = /^(Équipe|Référent·e|Joueur·se) : /;
const short = (c: TemplateColumn) => {
  const h = c.header.replace(PREFIX, "");
  return h.charAt(0).toUpperCase() + h.slice(1);
};

function isRequired(c: TemplateColumn, rules: RegistrationRules): boolean {
  if (c.key === "referentPhone") return rules.requireReferentPhone;
  if (c.key === "imageConsent") return rules.requireImageConsent;
  if (c.key === "affiliation") return rules.requireAffiliation;
  return c.required;
}

/** Libellé d'un champ : « * » si obligatoire, « (facultatif) » pour le téléphone non exigé. */
function fieldLabel(c: TemplateColumn, rules: RegistrationRules): string {
  const base = short(c);
  if (c.key === "referentPhone") return rules.requireReferentPhone ? `${base} *` : `${base} (facultatif)`;
  return isRequired(c, rules) ? `${base} *` : base;
}

const checkbox = () =>
  ({
    canvas: [{ type: "rect", x: 0, y: 1, w: BOX, h: BOX, lineWidth: 1 }],
    width: BOX + 4,
  }) as Content;

function fieldGrid(cols: TemplateColumn[], rules: RegistrationRules): Content {
  const body: TableCell[][] = [];
  for (let i = 0; i < cols.length; i += 2) {
    const row: TableCell[] = [];
    for (const c of cols.slice(i, i + 2)) {
      row.push({ text: fieldLabel(c, rules), bold: true, fontSize: 9, fillColor: "#eeeeee" }, { text: "" });
    }
    while (row.length < 4) row.push({ text: "" }, { text: "" });
    body.push(row);
  }
  return {
    table: { widths: [110, "*", 110, "*"], body },
    layout: { paddingTop: () => 6, paddingBottom: () => 6 },
    margin: [0, 0, 0, 8],
  };
}

function categoryBoxes(categories: string[]): Content {
  const rows: Content[] = [];
  for (let i = 0; i < categories.length; i += 4) {
    rows.push({
      columns: categories.slice(i, i + 4).map((c) => ({
        width: "25%",
        columns: [checkbox(), { width: "*", text: c, fontSize: 10 }],
        columnGap: 2,
      })),
      margin: [0, 2, 0, 2],
    });
  }
  return {
    stack: [{ text: "Catégorie (cochez une case) *", bold: true, fontSize: 9, margin: [0, 0, 0, 2] }, ...rows],
    margin: [0, 0, 0, 8],
  };
}

export function registrationFormDoc(input: RegistrationFormInput): TDocumentDefinitions {
  const { rules } = input;
  const col = (key: string) => TEMPLATE_COLUMNS.find((c) => c.key === key) as TemplateColumn;
  const players = TEMPLATE_COLUMNS.filter((c) => c.group === "player");
  const playerHeader: TableCell[] = players.map((c) => ({
    text: fieldLabel(c, rules),
    style: "tableHeader",
    fontSize: 7,
  }));
  const blankRow = (): TableCell[] => players.map(() => ({ text: "" }));

  const content: Content[] = [
    { text: input.tournament.name, style: "event" },
    {
      text: [input.tournament.dates, input.tournament.location].filter(Boolean).join(" · "),
      style: "meta",
      margin: [0, 0, 0, 2],
    },
    { text: "Fiche d'inscription d'équipe", style: "title", margin: [0, 0, 0, 4] },
    {
      text: "Les champs marqués * sont obligatoires. Écrivez en lettres capitales, lisiblement.",
      fontSize: 8,
      margin: [0, 0, 0, 6],
    },
    { text: "Équipe", style: "subtitle", margin: [0, 4, 0, 3] },
    fieldGrid([col("teamName"), col("organization")], rules),
    categoryBoxes(input.categories),
    { text: "Référent·e", style: "subtitle", margin: [0, 4, 0, 3] },
    fieldGrid([col("referentName"), col("referentFirstName"), col("referentEmail"), col("referentPhone")], rules),
    {
      text: `Joueur·ses (de ${rules.minPlayers} à ${rules.maxPlayers})`,
      style: "subtitle",
      margin: [0, 4, 0, 3],
    },
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        // Largeurs proportionnelles à celles du modèle Excel (770 pt utiles moins les marges des cellules en A4 paysage).
        widths: players.map((c) => Math.round(c.width * 2.8)),
        body: [playerHeader, ...Array.from({ length: rules.maxPlayers }, blankRow)],
      },
      layout: { paddingTop: () => 8, paddingBottom: () => 8, paddingLeft: () => 3, paddingRight: () => 3 },
      margin: [0, 0, 0, 10],
    },
    {
      unbreakable: true,
      stack: [
        { text: "Autorisation parentale", style: "subtitle", margin: [0, 4, 0, 3] },
        {
          text: "Je soussigné·e, référent·e de l'équipe, atteste avoir recueilli l'autorisation parentale (ou du ou de la représentant·e légal·e) pour chaque joueur·se mineur·e de l'équipe, et que les informations ci-dessus sont exactes.",
          fontSize: 9,
        },
        {
          columns: [
            { text: "Fait à : ______________________", margin: [0, 14, 0, 0] },
            { text: "Le : ____ / ____ / ________", margin: [0, 14, 0, 0] },
            { text: "Signature du ou de la référent·e :", margin: [0, 14, 0, 0] },
          ],
          fontSize: 9,
        },
        { text: "", margin: [0, 0, 0, 30] },
      ],
    },
  ];

  const doc = baseDoc({
    title: `Fiche d'inscription — ${input.tournament.name}`,
    versionLabel: "Fiche d'inscription",
    tournamentName: input.tournament.name,
    content,
  });
  return { ...doc, pageOrientation: "landscape" };
}

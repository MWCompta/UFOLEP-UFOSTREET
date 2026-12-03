import { describe, expect, it } from "vitest";
import {
  blankTemplateRows,
  parseTemplateDate,
  parseTemplateRows,
  TEMPLATE_COLUMNS,
  TEMPLATE_INSTRUCTIONS,
} from "@/lib/registration/excel-template";

const categories = [
  { id: "c-1", label: "11-14 ans" },
  { id: "c-2", label: "15-17 ans" },
];
const header = TEMPLATE_COLUMNS.map((c) => c.header);

function row(over: Record<string, unknown> = {}): unknown[] {
  const base: Record<string, unknown> = {
    teamName: "Les Lions",
    category: "11-14 ans",
    organization: "MJC",
    referentName: "Sam Durand",
    referentEmail: "sam@example.org",
    referentPhone: "0612345678",
    lastName: "Martin",
    firstName: "Lina",
    birthDate: "12/05/2014",
    gender: "F",
    streetNumber: "3",
    street: "rue des Lilas",
    postalCode: "54000",
    city: "Nancy",
    parentalConsent: "oui",
    imageConsent: "oui",
    affiliation: "aucune",
    licenceNumber: "",
    ...over,
  };
  return TEMPLATE_COLUMNS.map((c) => base[c.key]);
}

describe("modèle Excel vierge", () => {
  it("a exactement les en-têtes attendus et aucune ligne de données", () => {
    expect(blankTemplateRows()).toEqual([
      [
        "Nom de l'équipe",
        "Catégorie",
        "Structure",
        "Référent·e nom",
        "Référent·e e-mail",
        "Référent·e téléphone",
        "Nom",
        "Prénom",
        "Date de naissance (JJ/MM/AAAA)",
        "Genre (F/M/X)",
        "N°",
        "Voie",
        "Code postal",
        "Ville",
        "Autorisation parentale (oui/non)",
        "Droit à l'image (oui/non)",
        "Affiliation (licence/ufopass/aucune)",
        "N° de licence",
      ],
    ]);
  });

  it("les consignes sont en français et mentionnent le format de date et l'autorisation parentale", () => {
    const text = TEMPLATE_INSTRUCTIONS.join("\n");
    expect(text).toContain("JJ/MM/AAAA");
    expect(text).toContain("autorisation parentale");
    expect(text).toContain("une ligne par joueur·se");
  });
});

describe("parseTemplateDate", () => {
  it("numéro de série Excel (1900) → ISO", () => {
    expect(parseTemplateDate(41802)).toBe("2014-06-12");
    expect(parseTemplateDate(36526)).toBe("2000-01-01");
    expect(parseTemplateDate(61)).toBe("1900-03-01");
  });
  it("texte JJ/MM/AAAA → ISO ; invalide → null", () => {
    expect(parseTemplateDate("12/05/2014")).toBe("2014-05-12");
    expect(parseTemplateDate(" 1/2/2014 ")).toBe("2014-02-01");
    expect(parseTemplateDate("31/02/2014")).toBeNull();
    expect(parseTemplateDate("12-05-2014")).toBe("2014-05-12");
    expect(parseTemplateDate("12.05.2014")).toBe("2014-05-12");
    expect(parseTemplateDate("2014-05-12")).toBeNull();
    expect(parseTemplateDate("n'importe quoi")).toBeNull();
    expect(parseTemplateDate(-4)).toBeNull();
  });
  it("objet Date (cellule date lue par exceljs) → ISO", () => {
    expect(parseTemplateDate(new Date(Date.UTC(2014, 4, 12)))).toBe("2014-05-12");
  });
});

describe("parseTemplateRows", () => {
  it("regroupe les lignes par nom d'équipe et convertit les dates", () => {
    const rows = [
      header,
      row(),
      row({ firstName: "Léo", birthDate: 41802, gender: "m", parentalConsent: "non", affiliation: "licence", licenceNumber: "L1" }),
      row({ teamName: "les lions", category: "", organization: "", referentName: "", referentEmail: "", referentPhone: "", firstName: "Zoé" }),
      row({ teamName: "Les Ours", category: "15-17 ans", firstName: "Eli" }),
      [],
      row({}).map(() => ""),
    ];
    const { teams, errors } = parseTemplateRows(rows, categories);
    expect(errors).toEqual([]);
    expect(teams.map((t) => [t.name, t.categoryId, t.players.length])).toEqual([
      ["Les Lions", "c-1", 3],
      ["Les Ours", "c-2", 1],
    ]);
    expect(teams[0].players[1]).toMatchObject({
      birthDate: "2014-06-12",
      gender: "M",
      parentalConsent: false,
      affiliation: "licence",
      licenceNumber: "L1",
    });
    expect(teams[0].players[0]).toMatchObject({ birthDate: "2014-05-12", parentalConsent: true, affiliation: "none" });
  });

  it("catégorie inconnue → erreur sur la ligne (numéro de ligne Excel)", () => {
    const { errors } = parseTemplateRows([header, row(), row({ teamName: "Autre", category: "Vétérans" })], categories);
    expect(errors).toEqual([{ row: 3, message: "Catégorie inconnue : « Vétérans »." }]);
  });

  it("date invalide, oui/non invalide et équipe incohérente → erreurs par ligne", () => {
    const { errors } = parseTemplateRows(
      [header, row(), row({ birthDate: "demain", imageConsent: "peut-être" }), row({ category: "15-17 ans" })],
      categories,
    );
    expect(errors.map((e) => e.row)).toEqual([3, 3, 4]);
    expect(errors[0].message).toContain("Date de naissance invalide");
    expect(errors[2].message).toContain("diffèrent");
  });

  it("colonnes manquantes → erreur globale qui les liste", () => {
    const short = header.filter((h) => h !== "Ville" && h !== "Catégorie");
    const { teams, errors } = parseTemplateRows([short, ["x"]], categories);
    expect(teams).toEqual([]);
    expect(errors).toEqual([{ row: 1, global: true, message: "Colonnes manquantes : Catégorie, Ville." }]);
  });

  it("l'en-tête est comparé après suppression des espaces de bord, pas autrement", () => {
    const padded = header.map((h) => ` ${h} `);
    expect(parseTemplateRows([padded, row()], categories).errors).toEqual([]);
    const renamed = header.map((h) => (h === "Ville" ? "ville" : h));
    expect(parseTemplateRows([renamed, row()], categories).errors[0].message).toContain("Ville");
  });

  it("2 001 lignes → refus ; 2 000 acceptées", () => {
    const many = (n: number) => [header, ...Array.from({ length: n }, (_, i) => row({ teamName: `Équipe ${i}` }))];
    const refused = parseTemplateRows(many(2001), categories);
    expect(refused.teams).toEqual([]);
    expect(refused.errors[0].message).toContain("2000");
    expect(parseTemplateRows(many(2000), categories).errors).toEqual([]);
  });

  it("code postal numérique sans zéro initial est complété", () => {
    const { teams } = parseTemplateRows([header, row({ postalCode: 1000 })], categories);
    expect(teams[0].players[0].postalCode).toBe("01000");
  });
});

describe("messages d'import", () => {
  it("« CODE|équipe » → message français avec le nom de l'équipe", async () => {
    const { importRpcError } = await import("@/lib/registration/import-errors");
    expect(importRpcError("TEAM_NAME_TAKEN|Lions")).toBe("Équipe « Lions » : Ce nom d'équipe est déjà pris dans ce tournoi.");
    expect(importRpcError("TEAM_RENAMED|Lions", "Tigres")).toBe("Équipe « Lions » : déjà importée puis renommée en « Tigres »");
    expect(importRpcError("FORBIDDEN|")).toBe("Action non autorisée.");
    expect(importRpcError("TOO_MANY_TEAMS|")).toContain("200");
  });
});

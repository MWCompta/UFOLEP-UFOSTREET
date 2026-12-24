import { describe, expect, it } from "vitest";
import {
  blankTemplateRows,
  displayHeader,
  parseTemplateDate,
  parseTemplateRows,
  TEMPLATE_COLUMNS,
  TEMPLATE_INSTRUCTIONS,
} from "@/lib/registration/excel-template";

const categories = [
  { id: "c-1", label: "11-14 ans" },
  { id: "c-2", label: "15-17 ans" },
];
const [banner, header] = blankTemplateRows();
/** Ancien modèle (avant le prénom du ou de la référent·e) : une seule ligne d'en-tête. */
const legacyHeader = TEMPLATE_COLUMNS.filter((c) => !c.optionalColumn).map((c) => c.legacyHeaders![0]);

function row(over: Record<string, unknown> = {}): unknown[] {
  const base: Record<string, unknown> = {
    teamName: "Les Lions",
    category: "11-14 ans",
    organization: "MJC",
    referentName: "Durand",
    referentFirstName: "Sam",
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
  it("a un bandeau Équipe / Joueur·se, les en-têtes attendus (* = obligatoire) et aucune donnée", () => {
    expect(blankTemplateRows()).toEqual([
      [
        "ÉQUIPE : à recopier sur chaque ligne d'une même équipe",
        "",
        "",
        "",
        "",
        "",
        "",
        "JOUEUR·SE : une ligne par joueur·se",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ],
      [
        "Équipe : nom *",
        "Équipe : catégorie *",
        "Équipe : structure",
        "Référent·e : nom *",
        "Référent·e : prénom *",
        "Référent·e : e-mail *",
        "Référent·e : téléphone",
        "Joueur·se : nom *",
        "Joueur·se : prénom *",
        "Joueur·se : date de naissance (JJ/MM/AAAA) *",
        "Joueur·se : genre (F/M/X)",
        "Joueur·se : n° de rue",
        "Joueur·se : voie (rue, avenue…) *",
        "Joueur·se : code postal *",
        "Joueur·se : ville *",
        "Joueur·se : autorisation parentale (oui/non)",
        "Joueur·se : droit à l'image (oui/non)",
        "Joueur·se : affiliation (Licence/UFOPASS/TIPO/Aucune)",
        "Joueur·se : n° de licence",
      ],
    ]);
    expect(TEMPLATE_COLUMNS.filter((c) => c.group === "player").every((c) => c.header.startsWith("Joueur·se : "))).toBe(
      true,
    );
    expect(displayHeader(TEMPLATE_COLUMNS[2])).toBe("Équipe : structure");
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
      banner,
      header,
      row(),
      row({
        firstName: "Léo",
        birthDate: 41802,
        gender: "m",
        parentalConsent: "non",
        affiliation: "licence",
        licenceNumber: "L1",
      }),
      row({
        teamName: "les lions",
        category: "",
        organization: "",
        referentName: "",
        referentFirstName: "",
        referentEmail: "",
        referentPhone: "",
        firstName: "Zoé",
      }),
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
    expect(teams[0].players[0]).toMatchObject({
      birthDate: "2014-05-12",
      parentalConsent: true,
      affiliation: "none",
    });
  });

  it("plusieurs équipes dans le même fichier, les unes à la suite des autres", () => {
    const rows = [
      banner,
      header,
      ...["A", "B", "C"].map((f) => row({ firstName: f })),
      ...["D", "E", "F", "G"].map((f) =>
        row({
          teamName: "Les Ours",
          referentName: "Petit",
          referentFirstName: "Noa",
          firstName: f,
        }),
      ),
    ];
    const { teams, errors } = parseTemplateRows(rows, categories);
    expect(errors).toEqual([]);
    expect(teams.map((t) => [t.name, t.referentName, t.players.length])).toEqual([
      ["Les Lions", "Sam Durand", 3],
      ["Les Ours", "Noa Petit", 4],
    ]);
  });

  it("référent·e : prénom puis nom ; prénom manquant → erreur", () => {
    expect(parseTemplateRows([banner, header, row()], categories).teams[0].referentName).toBe("Sam Durand");
    const { errors } = parseTemplateRows([banner, header, row({ referentFirstName: "" })], categories);
    expect(errors).toEqual([{ row: 3, message: "Référent·e : prénom manquant." }]);
  });

  it("téléphone saisi en chiffres (nombre Excel) → zéro initial restitué", () => {
    const read = (phone: unknown) =>
      parseTemplateRows([banner, header, row({ referentPhone: phone })], categories).teams[0];
    expect(read(612345678).referentPhone).toBe("0612345678");
    expect(read("06 12 34 56 78").referentPhone).toBe("06 12 34 56 78");
    expect(read(33612345678).referentPhone).toBe("33612345678");
  });

  it("ancien modèle (en-têtes précédents, sans prénom du ou de la référent·e) toujours accepté", () => {
    const legacyRow = TEMPLATE_COLUMNS.filter((c) => !c.optionalColumn).map((c) => row()[TEMPLATE_COLUMNS.indexOf(c)]);
    const { teams, errors } = parseTemplateRows([legacyHeader, legacyRow], categories);
    expect(errors).toEqual([]);
    expect(teams[0]).toMatchObject({
      name: "Les Lions",
      referentName: "Durand",
      referentPhone: "0612345678",
    });
  });

  it("catégorie inconnue → erreur sur la ligne (numéro de ligne Excel)", () => {
    const { errors } = parseTemplateRows(
      [banner, header, row(), row({ teamName: "Autre", category: "Vétérans" })],
      categories,
    );
    expect(errors).toEqual([{ row: 4, message: "Catégorie inconnue : « Vétérans »." }]);
  });

  it("date invalide, oui/non invalide et équipe incohérente → erreurs par ligne", () => {
    const { errors } = parseTemplateRows(
      [banner, header, row(), row({ birthDate: "demain", imageConsent: "peut-être" }), row({ category: "15-17 ans" })],
      categories,
    );
    expect(errors.map((e) => e.row)).toEqual([4, 4, 5]);
    expect(errors[0].message).toContain("Date de naissance invalide");
    expect(errors[2].message).toContain("diffèrent");
  });

  it("référent·e différent·e sur une ligne suivante → incohérence", () => {
    const { errors } = parseTemplateRows([banner, header, row(), row({ referentFirstName: "Alex" })], categories);
    expect(errors).toEqual([
      {
        row: 4,
        message: "Les informations de l'équipe « Les Lions » diffèrent de celles de sa première ligne.",
      },
    ]);
  });

  it("colonnes manquantes → erreur globale qui les liste", () => {
    const short = header.filter((h) => h !== "Joueur·se : ville *" && h !== "Équipe : catégorie *");
    const { teams, errors } = parseTemplateRows([banner, short, ["x"]], categories);
    expect(teams).toEqual([]);
    expect(errors).toEqual([
      {
        row: 2,
        global: true,
        message: "Colonnes manquantes : Équipe : catégorie, Joueur·se : ville.",
      },
    ]);
  });

  it("l'en-tête est comparé après suppression des espaces de bord et de l'astérisque, pas autrement", () => {
    const padded = header.map((h) => ` ${h.replace(" *", "")} `);
    expect(parseTemplateRows([banner, padded, row()], categories).errors).toEqual([]);
    const renamed = header.map((h) => (h === "Joueur·se : ville *" ? "joueur·se : ville" : h));
    expect(parseTemplateRows([banner, renamed, row()], categories).errors[0].message).toContain("Joueur·se : ville");
  });

  it("2 001 lignes → refus ; 2 000 acceptées", () => {
    const many = (n: number) => [
      banner,
      header,
      ...Array.from({ length: n }, (_, i) => row({ teamName: `Équipe ${i}` })),
    ];
    const refused = parseTemplateRows(many(2001), categories);
    expect(refused.teams).toEqual([]);
    expect(refused.errors[0].message).toContain("2000");
    expect(parseTemplateRows(many(2000), categories).errors).toEqual([]);
  });

  it("code postal numérique sans zéro initial est complété", () => {
    const { teams } = parseTemplateRows([banner, header, row({ postalCode: 1000 })], categories);
    expect(teams[0].players[0].postalCode).toBe("01000");
  });
});

describe("messages d'import", () => {
  it("« CODE|équipe » → message français avec le nom de l'équipe", async () => {
    const { importRpcError } = await import("@/lib/registration/import-errors");
    expect(importRpcError("TEAM_NAME_TAKEN|Lions")).toBe(
      "Équipe « Lions » : Ce nom d'équipe est déjà pris dans ce tournoi.",
    );
    expect(importRpcError("TEAM_RENAMED|Lions", "Tigres")).toBe(
      "Équipe « Lions » : déjà importée puis renommée en « Tigres »",
    );
    expect(importRpcError("FORBIDDEN|")).toBe("Action non autorisée.");
    expect(importRpcError("TOO_MANY_TEAMS|")).toContain("200");
  });
});

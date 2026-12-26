import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { participantsWorkbook, qualifiedWorkbook, QUALIFIED_COLUMNS, toParticipantTeams, type ParticipantTeam } from "@/lib/closure/excel";
import { qualificationRows, savedDecisionRows, tipoWarning, toQualificationTeams, toQualifiedRows, type QualificationTeam } from "@/lib/closure/qualification";
import {
  AFFILIATION_LABELS,
  AFFILIATIONS,
  registrationFormSchema,
  soloFormSchema,
  toRpcPayload,
  toSoloRpcPayload,
  type RegistrationRules,
} from "@/lib/registration/forms";
import {
  AFFILIATION_LIST,
  blankTemplateRows,
  importTeamsSchema,
  parseTemplateRows,
  TEMPLATE_COLUMNS,
  TEMPLATE_SHEET,
} from "@/lib/registration/excel-template";
import { buildTemplateWorkbook, columnLetter } from "@/lib/registration/excel-template-workbook";
import { buildPlayerUpdate, playerEditSchema } from "@/lib/tournaments/teams";

// Titre fédéral TIPO (spec module 6b § 6.1) : sans numéro, valable en étape départementale,
// signalé (sans blocage) à la qualification nationale.

const rules: RegistrationRules = {
  minPlayers: 1,
  maxPlayers: 3,
  requireImageConsent: false,
  requireAffiliation: false,
  requireReferentPhone: false,
};

const player = (over: Record<string, unknown> = {}) => ({
  lastName: "Durand",
  firstName: "Léa",
  birthDate: "2014-05-12",
  gender: "F",
  streetNumber: "12",
  street: "Rue des Lilas",
  postalCode: "54300",
  city: "Lunéville",
  banId: "",
  parentalConsent: true,
  imageConsent: true,
  affiliation: "tipo",
  licenceNumber: "T-1",
  ...over,
});

const teamForm = (players = [player()]) => ({
  idempotencyKey: "6f1f6f8e-3c5b-4c1e-9f0a-2f5d3a1b7c90",
  contact_fax: "",
  team: {
    name: "Les Étoiles",
    categoryId: "0b0f7b7e-0a4f-4a49-8e43-7a1d9d6f2c11",
    organization: "",
    referentName: "Marie Martin",
    referentEmail: "marie@example.org",
    referentPhone: "",
    consentAttestation: true,
  },
  players,
});

describe("affiliations", () => {
  it("quatre valeurs et leurs libellés", () => {
    expect([...AFFILIATIONS].sort()).toEqual(["licence", "none", "tipo", "ufopass"]);
    expect(AFFILIATION_LABELS).toEqual({ licence: "Licence", ufopass: "UFOPASS", tipo: "TIPO", none: "Aucune" });
  });
});

describe("formulaires d'inscription", () => {
  it("équipe : TIPO accepté, numéro vidé (comme « Aucune »), licence et UFOPASS gardent le leur", () => {
    const parsed = registrationFormSchema(rules).parse(
      teamForm([
        player(),
        player({ affiliation: "none", licenceNumber: "X" }),
        player({ affiliation: "ufopass", licenceNumber: "U-2" }),
      ]),
    );
    expect(toRpcPayload(parsed).p_players.map((p) => [p.affiliation, p.licence_number])).toEqual([
      ["tipo", null],
      ["none", null],
      ["ufopass", "U-2"],
    ]);
  });

  it("équipe : TIPO satisfait l'affiliation obligatoire, « Aucune » non", () => {
    const strict = registrationFormSchema({ ...rules, requireAffiliation: true });
    expect(strict.safeParse(teamForm()).success).toBe(true);
    expect(strict.safeParse(teamForm([player({ affiliation: "none" })])).success).toBe(false);
    expect(strict.safeParse(teamForm([player({ affiliation: "autre" })])).success).toBe(false);
  });

  it("seul·e : TIPO accepté (affiliation obligatoire), numéro vidé", () => {
    const solo = {
      idempotencyKey: "6f1f6f8e-3c5b-4c1e-9f0a-2f5d3a1b7c90",
      contact_fax: "",
      categoryId: "0b0f7b7e-0a4f-4a49-8e43-7a1d9d6f2c11",
      player: player({ birthDate: "2000-05-12" }),
      contact: { name: "Léa Durand", email: "lea@example.org", phone: "" },
      consentAttestation: false,
    };
    const parsed = soloFormSchema({ ...rules, requireAffiliation: true }, "2027-04-10").parse(solo);
    expect(toSoloRpcPayload(parsed).p_agent).toMatchObject({ affiliation: "tipo", licence_number: null });
  });

  it("fiche équipe du chargé : TIPO accepté, numéro effacé", () => {
    const edited = playerEditSchema.parse({
      ...player({ parentalConsent: "on", imageConsent: "" }),
    });
    const update = buildPlayerUpdate({ street_number: "12", street: "Rue des Lilas", postal_code: "54300", city: "Lunéville" }, edited);
    expect(update).toMatchObject({ affiliation: "tipo", licence_number: null });
  });
});

describe("modèle Excel et import", () => {
  const categories = [{ id: "c-1", label: "11-14 ans" }];
  const row = (affiliation: string, licenceNumber = "") => {
    const base: Record<string, unknown> = {
      teamName: "Les Lions",
      category: "11-14 ans",
      referentName: "Durand",
      referentFirstName: "Sam",
      referentEmail: "sam@example.org",
      lastName: "Martin",
      firstName: "Lina",
      birthDate: "12/05/2014",
      street: "rue des Lilas",
      postalCode: "54000",
      city: "Nancy",
      parentalConsent: "oui",
      imageConsent: "oui",
      affiliation,
      licenceNumber,
    };
    return TEMPLATE_COLUMNS.map((c) => base[c.key] ?? "");
  };
  const [banner, header] = blankTemplateRows();

  it("liste déroulante : Licence, UFOPASS, TIPO, Aucune", async () => {
    expect(AFFILIATION_LIST).toEqual(["Licence", "UFOPASS", "TIPO", "Aucune"]);
    const wb = buildTemplateWorkbook(ExcelJS, ["11-14 ans"]);
    const reread = new ExcelJS.Workbook();
    await reread.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
    const letter = columnLetter(TEMPLATE_COLUMNS.findIndex((c) => c.key === "affiliation"));
    const validation = reread.getWorksheet(TEMPLATE_SHEET)!.getCell(`${letter}3`).dataValidation;
    expect(validation.formulae).toEqual(['"Licence,UFOPASS,TIPO,Aucune"']);
  });

  it("import : « TIPO » (toute casse) → tipo, numéro vidé ; anciennes valeurs toujours lues", () => {
    const { teams, errors } = parseTemplateRows(
      [banner, header, row("TIPO", "T-9"), row("tipo"), row("licence", "L1"), row("UFOPASS", "U1"), row("aucune", "X")],
      categories,
    );
    expect(errors).toEqual([]);
    expect(teams[0].players.map((p) => [p.affiliation, p.licenceNumber])).toEqual([
      ["tipo", ""],
      ["tipo", ""],
      ["licence", "L1"],
      ["ufopass", "U1"],
      ["none", ""],
    ]);
    expect(importTeamsSchema.safeParse(teams).success).toBe(true);
  });

  it("import : valeur inconnue → erreur qui cite TIPO", () => {
    const { errors } = parseTemplateRows([banner, header, row("autre")], categories);
    expect(errors).toEqual([{ row: 3, message: "Affiliation : Licence, UFOPASS, TIPO ou Aucune attendu." }]);
  });
});

const participant = (lastName: string, over: Partial<ParticipantTeam["players"][number]> = {}) => ({
  lastName,
  firstName: "Zoé",
  birthDate: "2012-03-04",
  gender: "F" as const,
  streetNumber: "12",
  street: "rue de l'Église",
  postalCode: "54000",
  city: "Nancy",
  parentalConsent: true,
  imageConsent: false,
  affiliation: "tipo" as const,
  licenceNumber: "T-1",
  eligibilityWaiver: null,
  inQpv: null,
  inFrr: null,
  ...over,
});

async function sheetValues(wb: ExcelJS.Workbook): Promise<unknown[][]> {
  const reread = new ExcelJS.Workbook();
  await reread.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  const rows: unknown[][] = [];
  reread.worksheets[0].eachRow({ includeEmpty: true }, (r) => {
    rows.push((r.values as unknown[]).slice(1));
  });
  return rows;
}

describe("exports de clôture", () => {
  it("Participants : colonne « Licence / UFOPASS / TIPO », valeur « TIPO », numéro vide", async () => {
    const team: ParticipantTeam = {
      number: 1,
      name: "Équipe 1",
      category: "11-14 ans",
      status: "present",
      organization: "",
      referentName: null,
      referentEmail: null,
      referentPhone: null,
      registeredVia: "online",
      consentAttestedAt: null,
      players: [participant("Alpha")],
    };
    const rows = await sheetValues(await participantsWorkbook([team], ExcelJS));
    const header = rows[3] as string[];
    expect(header).toContain("Licence / UFOPASS / TIPO");
    expect(header).not.toContain("Licence / UFOPASS");
    expect(rows[4][header.indexOf("Licence / UFOPASS / TIPO")]).toBe("TIPO");
    expect(rows[4][header.indexOf("N° de licence / UFOPASS")]).toBeUndefined();
  });

  it("Qualifiées : même colonne, valeur « TIPO », numéro vide", async () => {
    expect(QUALIFIED_COLUMNS[9]).toBe("Licence / UFOPASS / TIPO");
    const rows = await sheetValues(await qualifiedWorkbook([{ category: "11-14 ans", team: "Équipe 1", ...participant("Alpha") }], ExcelJS));
    expect(rows[4].slice(9)).toEqual(["TIPO"]);
  });

  it("lectures : TIPO accepté (participant·es et qualifiées)", () => {
    const p = {
      last_name: "A",
      first_name: "B",
      birth_date: "2012-03-04",
      gender: null,
      street_number: null,
      street: "rue",
      postal_code: "54000",
      city: "Nancy",
      parental_consent: true,
      image_consent: true,
      affiliation: "tipo",
      licence_number: null,
      eligibility_waiver: null,
      in_qpv: null,
      in_frr: null,
    };
    const teams = toParticipantTeams(
      [
        {
          number: 1,
          name: "E",
          category_id: "cA",
          status: "present",
          organization: "",
          referent_name: null,
          referent_email: null,
          referent_phone: null,
          registered_via: "online",
          consent_attested_at: null,
          players: [p],
        },
      ],
      [{ id: "cA", label: "11-14 ans" }],
    );
    expect(teams?.[0].players[0].affiliation).toBe("tipo");
    expect(toQualifiedRows([{ name: "E", category_id: "cA", players: [p] }], [])?.[0].affiliation).toBe("tipo");
  });
});

describe("qualification nationale", () => {
  it("tipoWarning : rien à 0, singulier, pluriel", () => {
    expect(tipoWarning(0)).toBeNull();
    expect(tipoWarning(1)).toBe("1 joueur·se en TIPO : licence ou UFOPASS nécessaire pour la finale nationale.");
    expect(tipoWarning(3)).toBe("3 joueur·ses en TIPO : licence ou UFOPASS nécessaire pour la finale nationale.");
  });

  it("toQualificationTeams : nombre de joueur·ses en TIPO par équipe", () => {
    expect(
      toQualificationTeams([
        { id: "t1", name: "A", category_id: "cA", status: "present", players: [{ affiliation: "tipo" }, { affiliation: "licence" }, { affiliation: "tipo" }] },
        { id: "t2", name: "B", category_id: "cA", status: "present", players: [] },
      ]),
    ).toEqual([
      { id: "t1", name: "A", categoryId: "cA", status: "present", tipoPlayers: 2 },
      { id: "t2", name: "B", categoryId: "cA", status: "present", tipoPlayers: 0 },
    ]);
  });

  const teams: QualificationTeam[] = [
    { id: "t1", name: "Proposée", categoryId: "cA", status: "present", tipoPlayers: 2 },
    { id: "t2", name: "Désignée", categoryId: "cA", status: "present", tipoPlayers: 1 },
    { id: "t3", name: "Sans TIPO", categoryId: "cB", status: "present", tipoPlayers: 0 },
  ];

  it("qualificationRows : TIPO de l'équipe confirmée, sinon de l'équipe proposée ; 0 sans équipe", () => {
    const rows = qualificationRows(
      [
        { categoryId: "cA", teamId: "t1", why: null },
        { categoryId: "cB", teamId: "t3", why: null },
        { categoryId: "cC", teamId: null, why: "tie" },
      ],
      [],
      teams,
    );
    expect(rows.map((r) => r.tipoPlayers)).toEqual([2, 0, 0]);
    const designated = qualificationRows(
      [{ categoryId: "cA", teamId: "t1", why: null }],
      [{ categoryId: "cA", teamId: "t2", designated: true, reason: "Désistement" }],
      teams,
    );
    expect(designated[0].tipoPlayers).toBe(1);
  });

  it("savedDecisionRows : TIPO de l'équipe confirmée", () => {
    expect(
      savedDecisionRows([{ categoryId: "cA", teamId: "t1", designated: false, reason: null }], ["cA"], teams)[0].tipoPlayers,
    ).toBe(2);
  });
});

describe("buildPlayerUpdate : numéro selon l'affiliation", () => {
  const stored = { street_number: "12", street: "Rue des Lilas", postal_code: "54300", city: "Lunéville" };
  const edit = (affiliation: string, licenceNumber: string) =>
    buildPlayerUpdate(stored, playerEditSchema.parse(player({ parentalConsent: "on", imageConsent: "", affiliation, licenceNumber })));
  it("UFOPASS et licence gardent leur numéro ; TIPO et Aucune l'effacent", () => {
    expect(edit("ufopass", "U-7").licence_number).toBe("U-7");
    expect(edit("licence", "L-7").licence_number).toBe("L-7");
    expect(edit("tipo", "T-7").licence_number).toBeNull();
    expect(edit("none", "X-7").licence_number).toBeNull();
  });
});

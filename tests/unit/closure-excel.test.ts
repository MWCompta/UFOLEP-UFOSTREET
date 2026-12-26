import { createRequire } from "node:module";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  participantsWorkbook,
  qualifiedWorkbook,
  QUALIFIED_COLUMNS,
  resultsWorkbook,
  sheetName,
  toParticipantTeams,
  type ParticipantTeam,
} from "@/lib/closure/excel";
import { EXPORT_FAILED, ExportError, exportFailureMessage } from "@/lib/closure/export-error";
import type { Closure, ClosureRow, ClosureUnit } from "@/lib/closure/results";

const row = (n: number, over: Partial<ClosureRow> = {}): ClosureRow => ({
  rank: n,
  teamId: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId: "cA",
  points: 10 - n,
  bonus: n === 1 ? 2 : 0,
  played: 3,
  wins: 3 - n,
  draws: 0,
  losses: n,
  goalDiff: 0,
  goalsFor: 0,
  forfeit: false,
  ...over,
});

const unit = (over: Partial<ClosureUnit> = {}): ClosureUnit => ({
  id: "cA",
  label: "11-14 ans",
  categoryIds: ["cA"],
  complete: true,
  gaps: { missingMatches: 0, finals: "none" },
  podium: [],
  finalRows: [row(1), row(2)],
  ...over,
});

const closure: Closure = {
  units: [
    unit(),
    unit({
      id: "g",
      label: "Mixte + Féminine : groupe [très] long / avec des caractères ? interdits *",
      categoryIds: ["cB", "cC"],
      complete: false,
      gaps: { missingMatches: 2, finals: "not_qualified" },
      finalRows: [row(3, { rank: 1, name: "=1+1" })],
    }),
  ],
  proposals: [],
  matches: [
    {
      phase: "preliminary",
      round: 1,
      workshop: "Atelier A",
      group: "11-14 ans",
      label: null,
      teams: [
        { name: "Équipe 1", score: 3, forfeit: false },
        { name: "Équipe 2", score: 1, forfeit: false },
      ],
      winner: 0,
      decidedBy: null,
    },
    {
      phase: "final",
      round: 1,
      workshop: null,
      group: "11-14 ans",
      label: "Finale",
      teams: [
        { name: "Équipe 1", score: null, forfeit: false },
        { name: "+33 l'équipe", score: null, forfeit: true },
      ],
      winner: 0,
      decidedBy: "forfeit",
    },
  ],
};

// jszip, dépendance d'exceljs : lecture brute des feuilles (balises de formule).
const JSZip = createRequire(createRequire(import.meta.url).resolve("exceljs"))("jszip") as {
  loadAsync(data: ArrayBuffer): Promise<{ files: Record<string, unknown>; file(path: string): { async(t: "string"): Promise<string> } | null }>;
};

/** Écrit le classeur puis le relit, comme le tableur de l'utilisateur·rice. */
async function roundTrip(wb: ExcelJS.Workbook) {
  const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  const reread = new ExcelJS.Workbook();
  await reread.xlsx.load(buffer);
  return { reread, buffer };
}

function values(sheet: ExcelJS.Worksheet): unknown[][] {
  const rows: unknown[][] = [];
  sheet.eachRow({ includeEmpty: true }, (r) => {
    rows.push((r.values as unknown[]).slice(1));
  });
  return rows;
}

describe("sheetName", () => {
  it("retire les caractères interdits, tronque à 31 caractères, évite les doublons", () => {
    const used = new Set<string>();
    expect(sheetName("A/B: [x]?*\\", used)).toBe("AB x");
    const long = sheetName("Une catégorie au nom vraiment beaucoup trop long", used);
    expect(long).toHaveLength(31);
    expect(sheetName("Une catégorie au nom vraiment beaucoup trop long", used)).toMatch(/ \(2\)$/);
    expect(sheetName("rencontres", new Set(["Rencontres"]))).toBe("rencontres (2)");
    expect(sheetName("'''", new Set())).toBe("Feuille");
  });
});

describe("resultsWorkbook", () => {
  it("une feuille par unité puis « Rencontres »", async () => {
    const { reread } = await roundTrip(await resultsWorkbook(closure, { excel: ExcelJS }));
    const names = reread.worksheets.map((w) => w.name);
    expect(names).toHaveLength(3);
    expect(names[0]).toBe("11-14 ans");
    expect(names[1]).toHaveLength(31);
    expect(names[1]).not.toMatch(/[\\/?*[\]:]/);
    expect(names[2]).toBe("Rencontres");
  });

  it("classement : titre, colonnes Place, Équipe, Points, V, N, D, Bonus", async () => {
    const { reread } = await roundTrip(await resultsWorkbook(closure, { excel: ExcelJS }));
    const rows = values(reread.worksheets[0]);
    expect(rows[1][0]).toBe("11-14 ans");
    expect(rows).not.toContainEqual(expect.arrayContaining(["Résultats incomplets"]));
    const header = rows.findIndex((r) => r[0] === "Place");
    expect(rows[header]).toEqual(["Place", "Équipe", "Points", "V", "N", "D", "Bonus"]);
    expect(rows[header + 1]).toEqual([1, "Équipe 1", 9, 2, 0, 1, 2]);
    expect(rows[header + 2]).toEqual([2, "Équipe 2", 8, 1, 0, 2, 0]);
  });

  it("unité incomplète : ligne de titre « Résultats incomplets »", async () => {
    const { reread } = await roundTrip(await resultsWorkbook(closure, { excel: ExcelJS }));
    const rows = values(reread.worksheets[1]);
    expect(rows[1][0]).toBe(closure.units[1].label);
    expect(rows[3][0]).toBe("Résultats incomplets");
  });

  it("places de la phase finale, ex æquo en toutes lettres", async () => {
    const c: Closure = {
      ...closure,
      units: [unit({ finalRows: [row(1, { finalPlace: 1 }), row(2, { finalPlace: 3, tied: true })] })],
    };
    const { reread } = await roundTrip(await resultsWorkbook(c, { excel: ExcelJS }));
    const rows = values(reread.worksheets[0]);
    const header = rows.findIndex((r) => r[0] === "Place");
    expect(rows[header + 1][0]).toBe(1);
    expect(rows[header + 2][0]).toBe("3e ex æquo");
  });

  it("Rencontres : phase, groupe, tour, atelier, équipes, scores, forfait", async () => {
    const { reread } = await roundTrip(await resultsWorkbook(closure, { excel: ExcelJS }));
    const rows = values(reread.getWorksheet("Rencontres")!);
    expect(rows[3]).toEqual(["Phase", "Groupe", "Tour", "Atelier", "Équipe 1", "Score 1", "Équipe 2", "Score 2", "Forfait"]);
    expect(rows[4]).toEqual(["Préliminaire", "11-14 ans", 1, "Atelier A", "Équipe 1", 3, "Équipe 2", 1]);
    expect(rows[5]).toEqual(["Phase finale", "11-14 ans", "Finale", undefined, "Équipe 1", undefined, "+33 l'équipe", undefined, "+33 l'équipe"]);
  });

  it("équipe forfait signalée ; catégorie précisée dans un groupe fusionné seulement", async () => {
    const c: Closure = {
      ...closure,
      units: [
        unit({ finalRows: [row(1, { forfeit: true })] }),
        unit({
          id: "g",
          label: "Mixte + Féminine",
          categoryIds: ["cB", "cC"],
          finalRows: [row(2, { categoryId: "cB" }), row(3, { categoryId: "cC", forfeit: true })],
        }),
      ],
    };
    const categories = [
      { id: "cA", label: "11-14 ans" },
      { id: "cB", label: "Mixte" },
      { id: "cC", label: "Féminine" },
    ];
    const { reread } = await roundTrip(await resultsWorkbook(c, { categories, excel: ExcelJS }));
    const names = (sheet: ExcelJS.Worksheet) => {
      const rows = values(sheet);
      return rows.slice(rows.findIndex((r) => r[0] === "Place") + 1).map((r) => r[1]);
    };
    expect(names(reread.worksheets[0])).toEqual(["Équipe 1 (forfait)"]);
    expect(names(reread.worksheets[1])).toEqual(["Équipe 2 (Mixte)", "Équipe 3 (Féminine) (forfait)"]);
  });

  it("tournoi sans aucun résultat : feuilles vides sans erreur", async () => {
    const empty: Closure = {
      units: [unit({ complete: false, finalRows: [], gaps: { missingMatches: 4, finals: "none" } })],
      proposals: [],
      matches: [],
    };
    const { reread } = await roundTrip(await resultsWorkbook(empty, { excel: ExcelJS }));
    expect(reread.worksheets.map((w) => w.name)).toEqual(["11-14 ans", "Rencontres"]);
    expect(values(reread.worksheets[0])[3][0]).toBe("Résultats incomplets");
  });
});

const player = (lastName: string, over: Partial<ParticipantTeam["players"][number]> = {}) => ({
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
  affiliation: "licence" as const,
  licenceNumber: "L-123",
  eligibilityWaiver: null,
  inQpv: true,
  inFrr: null,
  ...over,
});

const team = (n: number, status: ParticipantTeam["status"], players = [player(`Nom${n}`)]): ParticipantTeam => ({
  number: n,
  name: `Équipe ${n}`,
  category: "11-14 ans",
  status,
  organization: "MJC",
  referentName: "Réf",
  referentEmail: "ref@example.org",
  referentPhone: "+33612345678",
  registeredVia: "online",
  consentAttestedAt: "2026-06-01T10:00:00Z",
  players,
});

describe("participantsWorkbook", () => {
  it("seules les équipes confirmées, présentes ou forfait ; une ligne par joueur·se", async () => {
    const teams = [
      team(1, "confirmed", [player("Alpha"), player("Bravo")]),
      team(2, "present"),
      team(3, "forfeit"),
      team(4, "pending"),
      team(5, "waitlisted"),
      team(6, "rejected"),
    ];
    const { reread } = await roundTrip(await participantsWorkbook(teams, ExcelJS));
    const sheet = reread.worksheets[0];
    const rows = values(sheet);
    const header = rows[3] as string[];
    const nameCol = header.indexOf("Équipe");
    const lastCol = header.indexOf("Nom");
    expect(rows.slice(4).map((r) => [r[nameCol], r[lastCol]])).toEqual([
      ["Équipe 1", "Alpha"],
      ["Équipe 1", "Bravo"],
      ["Équipe 2", "Nom2"],
      ["Équipe 3", "Nom3"],
    ]);
    const first = rows[4];
    expect(first[header.indexOf("Statut")]).toBe("Confirmée");
    expect(first[header.indexOf("Voie")]).toBe("rue de l'Église");
    expect(first[header.indexOf("Licence / UFOPASS / TIPO")]).toBe("Licence");
    expect(first[header.indexOf("Autorisation parentale")]).toBe("Oui");
    expect(first[header.indexOf("Droit à l'image")]).toBe("Non");
    expect(first[header.indexOf("Quartier prioritaire (QPV)")]).toBe("Oui");
    expect(first[header.indexOf("Commune FRR")]).toBeUndefined();
    expect(first[header.indexOf("Date de naissance")]).toBe("04/03/2012");
  });
});

describe("qualifiedWorkbook", () => {
  it("colonnes dans l'ordre imposé, type Licence / UFOPASS / vide", async () => {
    const rows = [
      { category: "11-14 ans", team: "Équipe 1", ...player("Alpha") },
      { category: "11-14 ans", team: "Équipe 1", ...player("Bravo", { affiliation: "ufopass", licenceNumber: "U-9" }) },
      { category: "11-14 ans", team: "Équipe 1", ...player("Charlie", { affiliation: "none", licenceNumber: null, streetNumber: null }) },
    ];
    const { reread } = await roundTrip(await qualifiedWorkbook(rows, ExcelJS));
    const v = values(reread.worksheets[0]);
    expect(QUALIFIED_COLUMNS).toEqual([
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
    ]);
    expect(v[3]).toEqual(QUALIFIED_COLUMNS);
    expect(v[4]).toEqual(["11-14 ans", "Équipe 1", "Alpha", "Zoé", "04/03/2012", "12", "rue de l'Église", "54000", "Nancy", "Licence", "L-123"]);
    expect(v[5].slice(9)).toEqual(["UFOPASS", "U-9"]);
    expect([v[6][5], v[6][9], v[6][10]]).toEqual([undefined, undefined, undefined]);
  });
});

describe("aucune formule interprétée", () => {
  const dangerous = ["=1+1", "+33612345678", "-2+3", "@SUM(A1)", "\t=1", "\r=1"];
  // Le XML du fichier normalise le retour chariot en saut de ligne.
  const stored = dangerous.map((d) => d.replace(/\r/g, "\n"));

  it("valeurs en tête = + - @ tabulation retour : cellules texte, aucune formule", async () => {
    const teams = dangerous.map((d, i) =>
      team(i + 1, "confirmed", [player(d, { firstName: d, city: d, licenceNumber: d })]),
    );
    const wbs = [
      await participantsWorkbook(
        teams.map((t, i) => ({ ...t, name: dangerous[i], referentPhone: dangerous[i] })),
        ExcelJS,
      ),
      await qualifiedWorkbook(
        dangerous.map((d) => ({ category: d, team: d, ...player(d, { firstName: d }) })),
        ExcelJS,
      ),
      await resultsWorkbook(
        {
          units: [unit({ label: "=HYPERLINK(1)", finalRows: dangerous.map((d, i) => row(i + 1, { name: d })) })],
          proposals: [],
          matches: [{ ...closure.matches[0], workshop: "=1", group: "+1", teams: [{ name: "@x", score: 1, forfeit: true }] }],
        },
        { excel: ExcelJS },
      ),
    ];
    for (const wb of wbs) {
      const { reread: book, buffer } = await roundTrip(wb);
      // Aucune balise de formule dans le fichier.
      const zip = await JSZip.loadAsync(buffer);
      for (const path of Object.keys(zip.files).filter((p) => /^xl\/worksheets\/[^/]+\.xml$/.test(p))) {
        expect(await zip.file(path)!.async("string")).not.toMatch(/<f[ >]/);
      }
      const seen: string[] = [];
      for (const sheet of book.worksheets) {
        sheet.eachRow((r) =>
          r.eachCell((c) => {
            if (typeof c.value === "string" && stored.includes(c.value)) {
              expect(c.type).toBe(ExcelJS.ValueType.String);
              expect(c.formula).toBeUndefined();
              expect(c.numFmt).toBe("@");
              seen.push(c.value);
            }
          }),
        );
      }
      expect(new Set(seen)).toEqual(new Set(stored));
    }
  });
});

describe("toParticipantTeams", () => {
  const raw = {
    number: 3,
    name: "Les Aigles",
    category_id: "cA",
    status: "present",
    organization: "",
    referent_name: null,
    referent_email: null,
    referent_phone: null,
    registered_via: "free_agents",
    consent_attested_at: null,
    players: [
      {
        last_name: "Durand",
        first_name: "Léa",
        birth_date: "2012-01-02",
        gender: null,
        street_number: null,
        street: "rue A",
        postal_code: "54000",
        city: "Nancy",
        parental_consent: true,
        image_consent: true,
        affiliation: "none",
        licence_number: null,
        eligibility_waiver: null,
        in_qpv: null,
        in_frr: false,
      },
    ],
  };

  it("lignes lues en équipes de l'export, libellé de catégorie", () => {
    const [t] = toParticipantTeams([raw], [{ id: "cA", label: "11-14 ans" }])!;
    expect(t).toMatchObject({ number: 3, name: "Les Aigles", category: "11-14 ans", status: "present" });
    expect(t.players[0]).toMatchObject({ lastName: "Durand", firstName: "Léa", affiliation: "none", inFrr: false });
  });

  it("forme invalide : null", () => {
    expect(toParticipantTeams([{ ...raw, players: null }], [])).toBeNull();
  });
});

describe("exportFailureMessage", () => {
  it("message d'une ExportError tel quel, sinon message générique", () => {
    expect(exportFailureMessage(new ExportError("Aucun planning publié : aucun résultat à exporter."))).toBe(
      "Aucun planning publié : aucun résultat à exporter.",
    );
    expect(exportFailureMessage(new Error("network"))).toBe(EXPORT_FAILED);
    expect(exportFailureMessage("x")).toBe(EXPORT_FAILED);
  });
});

import { describe, expect, it } from "vitest";
import {
  NO_PROPOSAL,
  proposalNote,
  PROPOSAL_UNAVAILABLE,
  qualificationRows,
  savedDecisionRows,
  toDecisions,
  toQualificationTeams,
  toQualifiedRows,
  type QualificationDecision,
  type QualificationTeam,
} from "@/lib/closure/qualification";
import type { NationalProposal } from "@/lib/closure/results";

const teams: QualificationTeam[] = [
  { id: "t1", name: "Les Aigles", categoryId: "cA", status: "present", tipoPlayers: 0 },
  { id: "t2", name: "Les Ours", categoryId: "cA", status: "confirmed", tipoPlayers: 0 },
  { id: "t3", name: "Les Loups", categoryId: "cB", status: "present", tipoPlayers: 0 },
  { id: "t4", name: "Forfait FC", categoryId: "cB", status: "forfeit", tipoPlayers: 0 },
];

const confirmed = (categoryId: string, teamId: string, over: Partial<QualificationDecision> = {}): QualificationDecision => ({
  categoryId,
  teamId,
  designated: false,
  reason: null,
  ...over,
});

describe("qualificationRows", () => {
  it("décision égale à la proposition : pas d'écart", () => {
    const proposals: NationalProposal[] = [{ categoryId: "cA", teamId: "t1", why: null }];
    expect(qualificationRows(proposals, [confirmed("cA", "t1")], teams)).toEqual([
      {
        categoryId: "cA",
        proposed: "t1",
        why: null,
        decision: { teamId: "t1", designated: false, reason: null },
        drift: false,
        tipoPlayers: 0,
      },
    ]);
  });

  it("proposition changée après la confirmation : écart signalé", () => {
    const proposals: NationalProposal[] = [{ categoryId: "cA", teamId: "t2", why: null }];
    const [row] = qualificationRows(proposals, [confirmed("cA", "t1")], teams);
    expect(row.proposed).toBe("t2");
    expect(row.decision?.teamId).toBe("t1");
    expect(row.drift).toBe(true);
  });

  it("confirmation puis égalité à la 1re place : écart signalé", () => {
    const proposals: NationalProposal[] = [{ categoryId: "cA", teamId: null, why: "tie" }];
    expect(qualificationRows(proposals, [confirmed("cA", "t1")], teams)[0].drift).toBe(true);
  });

  it("équipe désignée avec motif : pas d'écart (la proposition n'était pas retenue)", () => {
    const proposals: NationalProposal[] = [{ categoryId: "cA", teamId: "t1", why: null }];
    const [row] = qualificationRows(proposals, [confirmed("cA", "t2", { designated: true, reason: "Désistement" })], teams);
    expect(row.decision).toEqual({ teamId: "t2", designated: true, reason: "Désistement" });
    expect(row.drift).toBe(false);
  });

  it("sans décision : proposition seule, pas d'écart ; ordre des propositions", () => {
    const proposals: NationalProposal[] = [
      { categoryId: "cB", teamId: "t3", why: null },
      { categoryId: "cA", teamId: null, why: "incomplete" },
    ];
    expect(qualificationRows(proposals, [], teams)).toEqual([
      { categoryId: "cB", proposed: "t3", why: null, decision: null, drift: false, tipoPlayers: 0 },
      { categoryId: "cA", proposed: null, why: "incomplete", decision: null, drift: false, tipoPlayers: 0 },
    ]);
  });

  it("équipe proposée qui ne peut pas être confirmée (autre catégorie, forfait, n'a pas pris part) : aucune proposition", () => {
    const proposals: NationalProposal[] = [
      { categoryId: "cA", teamId: "t3", why: null },
      { categoryId: "cB", teamId: "t4", why: null },
      { categoryId: "cC", teamId: "inconnue", why: null },
    ];
    expect(qualificationRows(proposals, [], teams).map((r) => [r.proposed, r.why])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });

  it("décision d'une catégorie absente des propositions : gardée (annulable), sans écart", () => {
    const rows = qualificationRows([], [confirmed("cA", "t1")], teams);
    expect(rows).toEqual([
      {
        categoryId: "cA",
        proposed: null,
        why: null,
        decision: { teamId: "t1", designated: false, reason: null },
        drift: false,
        tipoPlayers: 0,
      },
    ]);
  });
});

describe("savedDecisionRows", () => {
  it("décisions seules, ordre des catégories, sans proposition ni écart", () => {
    const decisions = [confirmed("cB", "t3"), confirmed("cZ", "t9"), confirmed("cA", "t2", { designated: true, reason: "Désistement" })];
    expect(savedDecisionRows(decisions, ["cA", "cB"], teams)).toEqual([
      { categoryId: "cA", proposed: null, why: null, decision: { teamId: "t2", designated: true, reason: "Désistement" }, drift: false, tipoPlayers: 0 },
      { categoryId: "cB", proposed: null, why: null, decision: { teamId: "t3", designated: false, reason: null }, drift: false, tipoPlayers: 0 },
      { categoryId: "cZ", proposed: null, why: null, decision: { teamId: "t9", designated: false, reason: null }, drift: false, tipoPlayers: 0 },
    ]);
    expect(savedDecisionRows([], ["cA"], teams)).toEqual([]);
    expect(PROPOSAL_UNAVAILABLE).toBe("Proposition indisponible");
  });
});

describe("proposalNote", () => {
  it("égalité : désigner l'équipe", () => {
    expect(proposalNote("tie")).toBe("Égalité à la 1re place : désignez l'équipe");
  });
  it("résultats incomplets", () => {
    expect(proposalNote("incomplete")).toBe("Résultats incomplets");
  });
  it("aucune équipe à proposer", () => {
    expect(proposalNote(null)).toBe(NO_PROPOSAL);
  });
});

describe("lectures", () => {
  it("toDecisions : lignes de national_qualifications ; forme invalide → null", () => {
    expect(
      toDecisions([{ category_id: "cA", team_id: "t1", designated: true, reason: "Désistement" }]),
    ).toEqual([{ categoryId: "cA", teamId: "t1", designated: true, reason: "Désistement" }]);
    expect(toDecisions([{ category_id: "cA" }])).toBeNull();
  });

  it("toQualificationTeams : équipes ; forme invalide → null", () => {
    expect(toQualificationTeams([{ id: "t1", name: "A", category_id: "cA", status: "present", players: [] }])).toEqual([
      { id: "t1", name: "A", categoryId: "cA", status: "present", tipoPlayers: 0 },
    ]);
    expect(toQualificationTeams(null)).toBeNull();
  });

  it("toQualifiedRows : une ligne par jeune, ordre des catégories, libellé de catégorie", () => {
    const player = (lastName: string) => ({
      last_name: lastName,
      first_name: "Lou",
      birth_date: "2012-03-04",
      street_number: null,
      street: "rue de l'Église",
      postal_code: "54000",
      city: "Nancy",
      affiliation: "ufopass",
      licence_number: "U123",
    });
    const rows = toQualifiedRows(
      [
        { name: "Les Loups", category_id: "cB", players: [player("Martin")] },
        { name: "=Les Aigles", category_id: "cA", players: [player("Durand"), player("Petit")] },
        { name: "Sans joueur", category_id: "cA", players: [] },
      ],
      [
        { id: "cA", label: "11-14 ans" },
        { id: "cB", label: "15-17 ans" },
      ],
    );
    expect(rows?.map((r) => [r.category, r.team, r.lastName])).toEqual([
      ["11-14 ans", "=Les Aigles", "Durand"],
      ["11-14 ans", "=Les Aigles", "Petit"],
      ["15-17 ans", "Les Loups", "Martin"],
    ]);
    expect(rows?.[0]).toMatchObject({
      firstName: "Lou",
      birthDate: "2012-03-04",
      streetNumber: null,
      street: "rue de l'Église",
      postalCode: "54000",
      city: "Nancy",
      affiliation: "ufopass",
      licenceNumber: "U123",
    });
    expect(toQualifiedRows([{ name: "A" }], [])).toBeNull();
  });
});

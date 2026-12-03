import { describe, expect, it } from "vitest";
import {
  isMinorOn,
  registrationFormErrorCode,
  registrationFormSchema,
  soloFormErrorCode,
  soloFormSchema,
  toSoloRpcPayload,
  toRpcPayload,
  type RegistrationRules,
} from "@/lib/registration/forms";

const rules: RegistrationRules = {
  minPlayers: 2,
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
  banId: "54329_0001_00012",
  parentalConsent: true,
  imageConsent: true,
  affiliation: "ufopass",
  licenceNumber: "",
  ...over,
});

const form = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: "6f1f6f8e-3c5b-4c1e-9f0a-2f5d3a1b7c90",
  contact_fax: "",
  team: {
    name: "Les Étoiles",
    categoryId: "0b0f7b7e-0a4f-4a49-8e43-7a1d9d6f2c11",
    organization: "Centre social",
    referentName: "Marie Martin",
    referentEmail: "Marie@Example.org",
    referentPhone: "06 12 34 56 78",
    consentAttestation: true,
  },
  players: [player(), player({ lastName: "Petit", firstName: "Tom", gender: "M" })],
  ...over,
});

describe("registrationFormSchema", () => {
  const schema = registrationFormSchema(rules);

  it("accepte un formulaire valide", () => {
    expect(schema.safeParse(form()).success).toBe(true);
  });

  it("rejette le champ piège rempli", () => {
    expect(schema.safeParse(form({ contact_fax: "http://spam.example" })).success).toBe(false);
  });

  it("rejette une licence sans numéro, l'accepte avec", () => {
    const bad = form({ players: [player({ affiliation: "licence", licenceNumber: " " }), player()] });
    expect(schema.safeParse(bad).success).toBe(false);
    const ok = form({ players: [player({ affiliation: "licence", licenceNumber: "L123" }), player()] });
    expect(schema.safeParse(ok).success).toBe(true);
  });

  it("rejette un code postal à 4 chiffres", () => {
    const bad = form({ players: [player({ postalCode: "5430" }), player()] });
    expect(schema.safeParse(bad).success).toBe(false);
  });

  it("rejette un nombre de joueur·ses hors bornes", () => {
    expect(schema.safeParse(form({ players: [player()] })).success).toBe(false);
    expect(schema.safeParse(form({ players: [player(), player(), player(), player()] })).success).toBe(false);
  });

  it("rejette une date de naissance impossible ou future", () => {
    expect(schema.safeParse(form({ players: [player({ birthDate: "2014-02-30" }), player()] })).success).toBe(false);
    expect(schema.safeParse(form({ players: [player({ birthDate: "2999-01-01" }), player()] })).success).toBe(false);
  });

  it("applique les exigences du tournoi (téléphone, droit à l'image, affiliation)", () => {
    const strict = registrationFormSchema({
      ...rules,
      requireImageConsent: true,
      requireAffiliation: true,
      requireReferentPhone: true,
    });
    expect(strict.safeParse(form()).success).toBe(true);
    const noPhone = form();
    (noPhone.team as Record<string, unknown>).referentPhone = "";
    expect(strict.safeParse(noPhone).success).toBe(false);
    expect(strict.safeParse(form({ players: [player({ imageConsent: false }), player()] })).success).toBe(false);
    expect(strict.safeParse(form({ players: [player({ affiliation: "none" }), player()] })).success).toBe(false);
    expect(schema.safeParse(form({ players: [player({ affiliation: "none", imageConsent: false }), player()] })).success).toBe(true);
  });

  it("exige l'attestation globale d'autorisation parentale (code dédié)", () => {
    for (const consentAttestation of [false, undefined, "true"]) {
      const r = schema.safeParse(form({ team: { ...form().team, consentAttestation } }));
      expect(r.success).toBe(false);
      if (!r.success) expect(registrationFormErrorCode(r.error)).toBe("CONSENT_ATTESTATION_REQUIRED");
    }
    const other = schema.safeParse(form({ contact_fax: "spam" }));
    expect(other.success).toBe(false);
    if (!other.success) expect(registrationFormErrorCode(other.error)).toBe("INVALID_FORM");
  });

  it("accepte des coordonnées valides ou absentes, refuse les valeurs hors bornes ou à moitié fournies", () => {
    const schema = registrationFormSchema(rules);
    const withPlayer = (over: Record<string, unknown>) => form({ players: [player(over), player()] });
    expect(schema.safeParse(withPlayer({ longitude: 6.49, latitude: 48.59, inseeCode: "54329" })).success).toBe(true);
    expect(schema.safeParse(withPlayer({ longitude: null, latitude: null, inseeCode: "" })).success).toBe(true);
    expect(schema.safeParse(withPlayer({ inseeCode: "2A004" })).success).toBe(true);
    expect(schema.safeParse(withPlayer({ longitude: 181, latitude: 48 })).success).toBe(false);
    expect(schema.safeParse(withPlayer({ longitude: 6, latitude: -91 })).success).toBe(false);
    expect(schema.safeParse(withPlayer({ longitude: 6, latitude: null })).success).toBe(false);
    expect(schema.safeParse(withPlayer({ inseeCode: "5432" })).success).toBe(false);
  });

  it("transmet coordonnées et code commune, sans priority_area", () => {
    const parsed = registrationFormSchema(rules).parse(
      form({ players: [player({ longitude: 6.49, latitude: 48.59, inseeCode: "54329" }), player()] }),
    );
    const { p_team, p_players } = toRpcPayload(parsed);
    expect(p_players[0]).toMatchObject({ longitude: 6.49, latitude: 48.59, insee_code: "54329" });
    expect(p_team).not.toHaveProperty("priority_area");
  });

  it("rejette un e-mail, un téléphone ou une catégorie invalides", () => {
    const t = (over: Record<string, unknown>) => form({ team: { ...form().team, ...over } });
    expect(schema.safeParse(t({ referentEmail: "pas-un-mail" })).success).toBe(false);
    expect(schema.safeParse(t({ referentPhone: "abc" })).success).toBe(false);
    expect(schema.safeParse(t({ categoryId: "x" })).success).toBe(false);
    expect(schema.safeParse(t({ name: "A" })).success).toBe(false);
  });
});

describe("toRpcPayload", () => {
  it("produit p_team / p_players avec les clés exactes de la RPC", () => {
    const parsed = registrationFormSchema(rules).parse(form());
    const { p_team, p_players } = toRpcPayload(parsed);
    expect(p_team).toEqual({
      category_id: "0b0f7b7e-0a4f-4a49-8e43-7a1d9d6f2c11",
      name: "Les Étoiles",
      organization: "Centre social",
      referent_name: "Marie Martin",
      referent_email: "marie@example.org",
      referent_phone: "06 12 34 56 78",
      consent_attestation: true,
    });
    expect(p_players).toHaveLength(2);
    expect(p_players[0]).toEqual({
      last_name: "Durand",
      first_name: "Léa",
      birth_date: "2014-05-12",
      gender: "F",
      street_number: "12",
      street: "Rue des Lilas",
      postal_code: "54300",
      city: "Lunéville",
      ban_id: "54329_0001_00012",
      longitude: null,
      latitude: null,
      insee_code: null,
      parental_consent: true,
      image_consent: true,
      affiliation: "ufopass",
      licence_number: null,
    });
  });

  it("envoie null pour les champs facultatifs vides", () => {
    const f = form({
      team: { ...form().team, organization: "", referentPhone: "" },
      players: [player({ gender: "", streetNumber: "", banId: "" }), player()],
    });
    const { p_team, p_players } = toRpcPayload(registrationFormSchema(rules).parse(f));
    expect(p_team.referent_phone).toBeNull();
    expect(p_team.organization).toBe("");
    expect(p_players[0]).toMatchObject({ gender: null, street_number: null, ban_id: null });
  });
});

describe("isMinorOn", () => {
  it("est mineur·e jusqu'à la veille des 18 ans à la date du tournoi", () => {
    expect(isMinorOn("2009-04-11", "2027-04-10")).toBe(true);
    expect(isMinorOn("2009-04-10", "2027-04-10")).toBe(false);
    expect(isMinorOn("n'importe quoi", "2027-04-10")).toBe(false);
  });
});

describe("soloFormSchema", () => {
  const startsOn = "2027-04-10";
  const schema = soloFormSchema(rules, startsOn);
  const solo = (over: Record<string, unknown> = {}, playerOver: Record<string, unknown> = {}) => ({
    idempotencyKey: "6f1f6f8e-3c5b-4c1e-9f0a-2f5d3a1b7c90",
    contact_fax: "",
    categoryId: "0b0f7b7e-0a4f-4a49-8e43-7a1d9d6f2c11",
    player: player({ birthDate: "2000-05-12", parentalConsent: false, ...playerOver }),
    contact: { name: "Léa Durand", email: "Lea@Example.org", phone: "" },
    consentAttestation: false,
    ...over,
  });
  const minorPlayer = { birthDate: "2014-05-12", parentalConsent: true };

  it("accepte un·e adulte sans attestation ni autorisation", () => {
    expect(schema.safeParse(solo()).success).toBe(true);
  });

  it("rejette le champ piège rempli et les champs requis manquants", () => {
    expect(schema.safeParse(solo({ contact_fax: "x" })).success).toBe(false);
    expect(schema.safeParse(solo({}, { lastName: "" })).success).toBe(false);
    expect(schema.safeParse(solo({ categoryId: "pas-un-uuid" })).success).toBe(false);
    expect(schema.safeParse(solo({ contact: { name: "", email: "a@b.fr", phone: "" } })).success).toBe(false);
    expect(schema.safeParse(solo({ contact: { name: "A", email: "pas-un-mail", phone: "" } })).success).toBe(false);
  });

  it("mineur·e : attestation et autorisation parentales obligatoires", () => {
    const noAttest = schema.safeParse(solo({ consentAttestation: false }, minorPlayer));
    expect(noAttest.success).toBe(false);
    if (!noAttest.success) expect(soloFormErrorCode(noAttest.error)).toBe("CONSENT_ATTESTATION_REQUIRED");
    expect(schema.safeParse(solo({ consentAttestation: true }, { ...minorPlayer, parentalConsent: false })).success).toBe(false);
    expect(schema.safeParse(solo({ consentAttestation: true }, minorPlayer)).success).toBe(true);
  });

  it("applique les exigences du tournoi", () => {
    const strict = soloFormSchema(
      { ...rules, requireImageConsent: true, requireAffiliation: true, requireReferentPhone: true },
      startsOn,
    );
    expect(strict.safeParse(solo({}, { imageConsent: true, affiliation: "ufopass" })).success).toBe(false); // téléphone
    const withPhone = solo({ contact: { name: "A", email: "a@b.fr", phone: "06 12 34 56 78" } });
    expect(strict.safeParse(withPhone).success).toBe(true);
    expect(strict.safeParse({ ...withPhone, player: player({ birthDate: "2000-05-12", parentalConsent: false, imageConsent: false }) }).success).toBe(false);
    expect(strict.safeParse({ ...withPhone, player: player({ birthDate: "2000-05-12", parentalConsent: false, affiliation: "none" }) }).success).toBe(false);
  });

  it("convertit vers l'argument p_agent (snake_case, contact en minuscules, vides → null)", () => {
    const parsed = schema.parse(solo({ consentAttestation: true }, { ...minorPlayer, streetNumber: "" }));
    const { p_agent } = toSoloRpcPayload(parsed);
    expect(p_agent).toMatchObject({
      category_id: "0b0f7b7e-0a4f-4a49-8e43-7a1d9d6f2c11",
      last_name: "Durand",
      street_number: null,
      contact_email: "lea@example.org",
      contact_phone: null,
      consent_attestation: true,
      parental_consent: true,
    });
  });
});

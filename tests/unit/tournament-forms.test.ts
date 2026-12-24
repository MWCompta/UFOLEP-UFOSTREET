import { describe, expect, it } from "vitest";
import { duplicateFormSchema, tournamentDetailsSchema, tournamentFormSchema } from "@/lib/tournaments/forms";
import { randomSlugSuffix } from "@/lib/tournaments/suffix";

const valid = {
  committeeId: "",
  name: "RDV Lunéville",
  eventType: "rdv",
  startsOn: "2027-04-23",
  endsOn: "2027-04-23",
  location: "Gymnase",
  description: "",
  nationalQualifier: "oui",
};

describe("tournamentFormSchema", () => {
  it("accepte un formulaire valide (comité vide => null)", () => {
    const r = tournamentFormSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.committeeId).toBeNull();
  });
  it("refuse un nom trop court", () => {
    expect(tournamentFormSchema.safeParse({ ...valid, name: "ab" }).success).toBe(false);
  });
  it("refuse ends_on < starts_on", () => {
    expect(tournamentFormSchema.safeParse({ ...valid, endsOn: "2027-04-22" }).success).toBe(false);
  });
  it("refuse une date inexistante et un type inconnu", () => {
    expect(tournamentFormSchema.safeParse({ ...valid, startsOn: "2027-02-31" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...valid, eventType: "x" }).success).toBe(false);
  });
});

describe("option « tournoi qualifiant pour la finale nationale »", () => {
  it("création : réponse obligatoire (absente ou vide => erreur)", () => {
    const { nationalQualifier: _, ...without } = valid;
    void _;
    expect(tournamentFormSchema.safeParse(without).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...valid, nationalQualifier: "" }).success).toBe(false);
    expect(tournamentFormSchema.safeParse({ ...valid, nationalQualifier: "peut-être" }).success).toBe(false);
  });
  it("création : « oui » / « non » => booléen", () => {
    expect(tournamentFormSchema.parse(valid).nationalQualifier).toBe(true);
    expect(tournamentFormSchema.parse({ ...valid, nationalQualifier: "non" }).nationalQualifier).toBe(false);
  });
  it("informations : absente (tournoi archivé) => inchangée ; « non » => false", () => {
    const { committeeId: _c, nationalQualifier: _n, ...details } = valid;
    void _c;
    void _n;
    expect(tournamentDetailsSchema.parse(details).nationalQualifier).toBeUndefined();
    expect(tournamentDetailsSchema.parse({ ...details, nationalQualifier: "non" }).nationalQualifier).toBe(false);
  });
});

describe("duplicateFormSchema", () => {
  it("refuse ends_on < starts_on", () => {
    expect(
      duplicateFormSchema.safeParse({ name: "Copie", startsOn: "2027-05-02", endsOn: "2027-05-01" }).success,
    ).toBe(false);
  });
  it("accepte des dates valides", () => {
    expect(
      duplicateFormSchema.safeParse({ name: "Copie", startsOn: "2027-05-01", endsOn: "2027-05-01" }).success,
    ).toBe(true);
  });
});

describe("randomSlugSuffix", () => {
  it("4 caractères alphanumériques minuscules", () => {
    for (let i = 0; i < 50; i++) expect(randomSlugSuffix()).toMatch(/^[a-z0-9]{4}$/);
  });
});

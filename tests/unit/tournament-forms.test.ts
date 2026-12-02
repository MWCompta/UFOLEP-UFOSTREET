import { describe, expect, it } from "vitest";
import { duplicateFormSchema, tournamentFormSchema } from "@/lib/tournaments/forms";
import { randomSlugSuffix } from "@/lib/tournaments/suffix";

const valid = {
  committeeId: "",
  name: "RDV Lunéville",
  eventType: "rdv",
  startsOn: "2027-04-23",
  endsOn: "2027-04-23",
  location: "Gymnase",
  description: "",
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

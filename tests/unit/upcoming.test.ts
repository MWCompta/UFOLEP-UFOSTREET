import { describe, expect, it } from "vitest";
import { UPCOMING_STATUSES, dateBadge, parisToday, publicPeriod } from "@/lib/tournaments/upcoming";

describe("parisToday", () => {
  it("donne la date du jour à Paris (après minuit à Paris, veille en UTC)", () => {
    expect(parisToday(new Date("2027-04-22T22:30:00Z"))).toBe("2027-04-23");
  });
  it("en hiver aussi", () => {
    expect(parisToday(new Date("2027-01-10T12:00:00Z"))).toBe("2027-01-10");
  });
});

describe("publicPeriod", () => {
  it("un seul jour", () => {
    expect(publicPeriod("2027-04-23", "2027-04-23")).toBe("23 avril 2027");
  });
  it("plusieurs jours", () => {
    expect(publicPeriod("2027-04-23", "2027-04-25")).toBe("du 23 avril 2027 au 25 avril 2027");
  });
});

describe("dateBadge", () => {
  it("jour et mois abrégé", () => {
    expect(dateBadge("2027-04-03")).toEqual({ day: "03", month: "avr." });
  });
});

describe("UPCOMING_STATUSES", () => {
  it("exclut les brouillons et les tournois terminés", () => {
    expect(UPCOMING_STATUSES).not.toContain("draft");
    expect(UPCOMING_STATUSES).not.toContain("finished");
    expect(UPCOMING_STATUSES).not.toContain("archived");
  });
});

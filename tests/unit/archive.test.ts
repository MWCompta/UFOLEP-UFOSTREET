import { describe, expect, it } from "vitest";
import { archiveInfo, autoArchiveDate } from "@/lib/tournaments/archive";

describe("archiveInfo", () => {
  it("tournoi terminé : date d'archivage automatique en toutes lettres (nuit qui suit l'échéance)", () => {
    expect(archiveInfo({ status: "finished", dueOn: "2027-05-31", suspended: false })).toEqual({
      kind: "due",
      label: "Archivage automatique le 1er juin 2027",
    });
    expect(archiveInfo({ status: "finished", dueOn: "2027-12-31", suspended: false })).toEqual({
      kind: "due",
      label: "Archivage automatique le 1er janvier 2028",
    });
    expect(archiveInfo({ status: "finished", dueOn: "2027-03-14", suspended: false })).toEqual({
      kind: "due",
      label: "Archivage automatique le 15 mars 2027",
    });
  });

  it("suspendu : l'emporte sur la date", () => {
    expect(archiveInfo({ status: "finished", dueOn: "2027-05-31", suspended: true })).toEqual({ kind: "suspended" });
    expect(archiveInfo({ status: "finished", dueOn: null, suspended: true })).toEqual({ kind: "suspended" });
  });

  it("null pour les autres statuts ou une échéance inconnue ou illisible", () => {
    for (const status of ["draft", "registration_open", "in_progress", "archived"]) {
      expect(archiveInfo({ status, dueOn: "2027-05-31", suspended: true })).toBeNull();
    }
    expect(archiveInfo({ status: "finished", dueOn: null, suspended: false })).toBeNull();
    expect(archiveInfo({ status: "finished", dueOn: "31/05/2027", suspended: false })).toBeNull();
    expect(archiveInfo({ status: "finished", dueOn: "2027-02-30", suspended: false })).toBeNull();
  });
});

describe("autoArchiveDate", () => {
  it("nuit qui suit l'échéance, en toutes lettres ; null si inconnue ou illisible", () => {
    expect(autoArchiveDate("2027-05-31")).toBe("1er juin 2027");
    expect(autoArchiveDate("2027-03-14")).toBe("15 mars 2027");
    expect(autoArchiveDate(null)).toBeNull();
    expect(autoArchiveDate("2027-02-30")).toBeNull();
  });
});

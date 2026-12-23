import { describe, expect, it } from "vitest";
import type { ScheduleDraft } from "@/domain/schedule/types";
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from "@/lib/schedule/local-draft";

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

/** Stockage bloqué (navigation privée stricte, cookies refusés) : chaque accès lève. */
const blocked = new Proxy({} as Storage, {
  get() {
    throw new DOMException("bloqué", "SecurityError");
  },
});

const draft = (seed: number): ScheduleDraft => ({
  settings: { scenario: "single_day", oddTeamMode: "bye", seed },
  roundMinutes: 12,
  days: [{ dayIndex: 1, date: "2027-04-10", startTime: "13:30", targetEndTime: null, roundCount: 2, categoryIds: null }],
  breaks: [],
  matches: [],
});

describe("brouillon local (sessionStorage)", () => {
  it("écrit, relit par tournoi, efface", () => {
    const storage = memoryStorage();
    writeLocalDraft(storage, "t1", draft(1));
    writeLocalDraft(storage, "t2", draft(2));
    expect(readLocalDraft(storage, "t1")).toEqual(draft(1));
    expect(readLocalDraft(storage, "t2")).toEqual(draft(2));
    clearLocalDraft(storage, "t1");
    expect(readLocalDraft(storage, "t1")).toBeNull();
    expect(readLocalDraft(storage, "t2")).toEqual(draft(2));
  });

  it("ignore un contenu illisible", () => {
    const storage = memoryStorage();
    storage.setItem("planning-brouillon:t1", "{pas du json");
    expect(readLocalDraft(storage, "t1")).toBeNull();
    storage.setItem("planning-brouillon:t1", JSON.stringify({ days: "x" }));
    expect(readLocalDraft(storage, "t1")).toBeNull();
  });

  it("copie antérieure aux groupes de rencontre : le groupe d'une rencontre est sa catégorie", () => {
    const storage = memoryStorage();
    const match = { phase: "rotation", round: 1, workshopId: "w1", teams: [{ teamId: "a", position: 1 }] };
    storage.setItem("planning-brouillon:t1", JSON.stringify({ ...draft(1), matches: [{ ...match, categoryId: "c1" }] }));
    expect(readLocalDraft(storage, "t1")?.matches).toEqual([{ ...match, groupId: "c1" }]);
  });

  it("stockage bloqué ou absent : aucune exception", () => {
    for (const storage of [blocked, null]) {
      expect(() => writeLocalDraft(storage, "t1", draft(1))).not.toThrow();
      expect(readLocalDraft(storage, "t1")).toBeNull();
      expect(() => clearLocalDraft(storage, "t1")).not.toThrow();
    }
  });
});

import { describe, expect, it } from "vitest";
import type { Content } from "pdfmake/interfaces";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { globalGridDoc } from "@/lib/pdf/global-grid";
import { registrationFormDoc } from "@/lib/pdf/registration-form";
import { publishedScheduleSchema } from "@/lib/schedule/published";

const team = (n: number, categoryId: string) =>
  ({ id: `t${n}`, number: n, name: `Equipe${n}`, categoryId, groupId: categoryId, status: "confirmed", players: [] }) as unknown as TeamRef;
const workshop = (i: number): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier${i}`,
  locationLabel: `Terrain${i}`,
  ruleType: "versus",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
});
const pt = (n: number, position: number) => ({ teamId: `t${n}`, position });

/** 12 ateliers, deux catégories (équipes 1-2 : cA, 3-4 : cB), un tour, une pause. */
function make(workshopCount: number) {
  const matches: ScheduleDraft["matches"] = [];
  for (let i = 1; i <= workshopCount; i++) {
    const [a, b, cat] = i % 2 ? [1, 2, "cA"] : [3, 4, "cB"];
    matches.push({ phase: "rotation", round: 1, workshopId: `w${i}`, groupId: cat, teams: [pt(a, 1), pt(b, 2)] });
  }
  return snapshotOf(workshopCount, matches, []);
}

/** cA et cB regroupées (g-ab) : une rencontre mêle les équipes 1 (cA) et 3 (cB). */
function makeMerged() {
  return snapshotOf(
    2,
    [{ phase: "rotation", round: 1, workshopId: "w1", groupId: "g-ab", teams: [pt(1, 1), pt(3, 2)] }],
    [{ id: "g-ab", categoryIds: ["cA", "cB"], finalsMerged: false }],
  );
}

function snapshotOf(
  workshopCount: number,
  matches: ScheduleDraft["matches"],
  groups: { id: string; categoryIds: string[]; finalsMerged: boolean }[],
) {
  const groupOf = (c: string) => groups.find((g) => g.categoryIds.includes(c))?.id ?? c;
  const draft: ScheduleDraft = {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 10,
    days: [
      { dayIndex: 1, date: "2026-06-20", startTime: "09:00", targetEndTime: null, roundCount: 2, categoryIds: null },
    ],
    breaks: [{ dayIndex: 1, afterRound: 1, kind: "snack", label: "Goûter", minutes: 15, sortOrder: 0 }],
    matches: [
      ...matches,
      { phase: "rotation", round: 2, workshopId: "w1", groupId: groupOf("cA"), teams: [pt(1, 1), pt(2, 2)] },
    ],
  };
  return publishedScheduleSchema.parse({
    version: 1,
    publishedAt: "2026-06-14T07:05:00Z",
    snapshot: buildSnapshot(draft, {
      tournament: { id: "x", name: "T", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-20" },
      teams: [team(1, "cA"), team(2, "cA"), team(3, "cB"), team(4, "cB")].map((t) => ({
        ...t,
        groupId: groupOf(t.categoryId),
      })),
      workshops: Array.from({ length: workshopCount }, (_, i) => workshop(i + 1)),
      categories: [
        { id: "cA", label: "Cat A" },
        { id: "cB", label: "Cat B" },
      ],
      groups,
      generatedAt: "2026-06-14T07:00:00.000Z",
    }),
  }).snapshot;
}

const tournament = { name: "UFO Lyon", location: "Gerland", dates: "20 juin 2026" };
type Tbl = { table: { headerRows: number; widths: unknown[]; body: unknown[][] } };
function tables(node: unknown): Tbl[] {
  if (Array.isArray(node)) return node.flatMap(tables);
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    return [...("table" in o ? [o as unknown as Tbl] : []), ...Object.values(o).flatMap(tables)];
  }
  return [];
}
const input = (snapshot: ReturnType<typeof make>, over = {}) => ({
  snapshot,
  version: 1,
  publishedAt: "2026-06-14T07:05:00Z",
  tournament,
  categoryId: null,
  perCategory: false,
  ...over,
});

describe("globalGridDoc", () => {
  it("paysage ; 12 ateliers : 2 tableaux par jour, colonne horaire dans chacun, en-têtes répétés", () => {
    const doc = globalGridDoc(input(make(12)));
    expect(doc.pageOrientation).toBe("landscape");
    const t = tables(doc.content);
    expect(t).toHaveLength(2);
    for (const x of t) {
      expect(x.table.headerRows).toBe(1);
      expect(JSON.stringify(x.table.body[0][0])).toContain("Tour / Horaire");
    }
    expect(JSON.stringify(t[0].table.body[0])).toContain("Atelier1");
    expect(JSON.stringify(t[1].table.body[0])).toContain("Atelier12");
    expect(JSON.stringify(t[1].table.body[0])).not.toContain('Atelier1"');
  });

  it("8 ateliers : un seul tableau ; pause et horaires présents", () => {
    const doc = globalGridDoc(input(make(8)));
    expect(tables(doc.content)).toHaveLength(1);
    const text = JSON.stringify(doc.content);
    expect(text).toContain("Goûter");
    expect(text).toContain("09:00 – 09:10");
    expect(text).toContain("Jour 1");
  });

  it("perCategory : une grille par catégorie et un saut de page", () => {
    const doc = globalGridDoc(input(make(4), { perCategory: true }));
    const blocks = doc.content as Content[];
    expect(blocks).toHaveLength(2);
    expect((blocks[0] as { pageBreak?: string }).pageBreak).toBeUndefined();
    expect((blocks[1] as { pageBreak?: string }).pageBreak).toBe("before");
    expect(JSON.stringify(blocks[0])).toContain("Cat A");
    expect(JSON.stringify(blocks[1])).toContain("Cat B");
  });

  it("filtre catégorie : aucune équipe d'une autre catégorie", () => {
    const text = JSON.stringify(globalGridDoc(input(make(4), { categoryId: "cA" })).content);
    expect(text).toContain("Equipe1");
    expect(text).not.toContain("Equipe3");
    expect(text).not.toContain("Equipe4");
    expect(text).toContain("Planning global · Cat A");
    expect(text).not.toContain("Cat A +");
  });

  it("groupe fusionné : nom du groupe et catégorie de chaque équipe dans la case, une grille pour le groupe", () => {
    const text = JSON.stringify(globalGridDoc(input(makeMerged())).content);
    expect(text).toContain("Cat A + Cat B\\nn° 1 Equipe1 (Cat A)\\nn° 3 Equipe3 (Cat B)");
    const blocks = globalGridDoc(input(makeMerged(), { perCategory: true })).content as Content[];
    expect(blocks).toHaveLength(1);
    expect(JSON.stringify(blocks[0])).toContain("Planning global · Cat A + Cat B");
    // Filtre sur une catégorie du groupe : la rencontre du groupe reste.
    const filtered = JSON.stringify(globalGridDoc(input(makeMerged(), { categoryId: "cB" })).content);
    expect(filtered).toContain("Equipe1 (Cat A)");
    // Le titre nomme le groupe de la catégorie filtrée.
    expect(filtered).toContain("Planning global · Cat A + Cat B");
  });

  it("pied : version ou BROUILLON", () => {
    const f = globalGridDoc(input(make(4), { version: null, publishedAt: null })).footer as (
      p: number,
      c: number,
    ) => Content;
    expect(JSON.stringify(f(1, 1))).toContain("BROUILLON · UFO Lyon");
  });
});

describe("registrationFormDoc", () => {
  const rules = {
    minPlayers: 3,
    maxPlayers: 5,
    requireImageConsent: false,
    requireAffiliation: false,
    requireReferentPhone: false,
  };
  const doc = registrationFormDoc({ tournament, categories: ["11-14 ans", "15-17 ans"], rules });
  const playerTable = () => tables(doc.content).find((t) => t.table.headerRows === 1) as Tbl;

  it("maxPlayers = 5 : 5 lignes joueur·se, cellules vides", () => {
    const body = playerTable().table.body;
    expect(body).toHaveLength(6);
    for (const row of body.slice(1))
      for (const cell of row) expect(JSON.stringify(cell)).toBe(JSON.stringify({ text: "" }));
  });

  it("colonnes du modèle Excel et équipe / référent·e", () => {
    const text = JSON.stringify(doc.content);
    for (const s of [
      "Équipe",
      "Structure",
      "Référent·e",
      "Prénom",
      "E-mail",
      "Date de naissance",
      "11-14 ans",
      "15-17 ans",
      "Autorisation parentale",
    ])
      expect(text).toContain(s);
    expect(doc.pageOrientation).toBe("landscape");
  });

  it("téléphone : facultatif quand non exigé, obligatoire sinon", () => {
    expect(JSON.stringify(doc.content)).toContain("Téléphone (facultatif)");
    const req = registrationFormDoc({ tournament, categories: [], rules: { ...rules, requireReferentPhone: true } });
    expect(JSON.stringify(req.content)).not.toContain("(facultatif)");
  });
});

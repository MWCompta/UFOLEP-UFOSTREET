import { describe, expect, it } from "vitest";
import type { Content } from "pdfmake/interfaces";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { scoringRuleSummary } from "@/domain/scoring/rules";
import { footer, pdfFileName, teamSubset, timeRange, workshopSubset } from "@/lib/pdf/common";
import { teamSheetsDoc } from "@/lib/pdf/team-sheets";
import { workshopSheetsDoc } from "@/lib/pdf/workshop-sheets";
import { publishedScheduleSchema } from "@/lib/schedule/published";

/** Joueur·ses de la fixture : aucune de ces chaînes ne doit apparaître dans un PDF. */
const PLAYERS = [
  { firstName: "Zéphyrine", lastName: "Quatrebarbes", birthDate: "2012-03-04" },
  { firstName: "Anatole", lastName: "Vauquelinard", birthDate: "2011-07-19" },
];

// Équipes portant (à tort) leurs joueur·ses : l'instantané ne doit rien en retenir.
const team = (n: number, categoryId: string): TeamRef =>
  ({ id: `t${n}`, number: n, name: `Équipe ${n}`, categoryId, groupId: categoryId, status: "confirmed", players: PLAYERS }) as TeamRef;
const workshop = (id: string, over: Partial<WorkshopRef> = {}): WorkshopRef => ({
  id,
  label: `Atelier ${id}`,
  locationLabel: `Terrain ${id}`,
  ruleType: "versus",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
  ...over,
});
const pt = (n: number, position: number) => ({ teamId: `t${n}`, position });

// Trois équipes, une au repos à chaque tour, goûter entre les tours 1 et 2.
const draft: ScheduleDraft = {
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
  roundMinutes: 10,
  days: [
    { dayIndex: 1, date: "2026-06-20", startTime: "09:00", targetEndTime: null, roundCount: 3, categoryIds: null },
  ],
  breaks: [{ dayIndex: 1, afterRound: 1, kind: "snack", label: "Goûter", minutes: 15, sortOrder: 0 }],
  matches: [
    { phase: "rotation", round: 1, workshopId: "w1", groupId: "cA", teams: [pt(1, 1), pt(2, 2)] },
    { phase: "rotation", round: 2, workshopId: "w2", groupId: "cA", teams: [pt(2, 1), pt(3, 2)] },
    { phase: "rotation", round: 3, workshopId: "w1", groupId: "cA", teams: [pt(3, 1), pt(1, 2)] },
  ],
};

const snapshot = publishedScheduleSchema.parse({
  version: 2,
  publishedAt: "2026-06-14T07:05:00Z",
  snapshot: buildSnapshot(draft, {
    tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-20" },
    teams: [team(1, "cA"), team(2, "cA"), team(3, "cA")],
    workshops: [workshop("w1"), workshop("w2")],
    categories: [{ id: "cA", label: "11-14 ans" }],
    groups: [],
    generatedAt: "2026-06-14T07:00:00.000Z",
  }),
}).snapshot;

const tournament = { name: "UFO Street Lyon", location: "Parc de Gerland", dates: "20 juin 2026" };
const urls = { 1: "https://x.test/t/t/equipe/1", 2: "https://x.test/t/t/equipe/2", 3: "https://x.test/t/t/equipe/3" };
const qr = { 1: "<svg>1</svg>", 2: "<svg>2</svg>", 3: "<svg>3</svg>" };

const teamDoc = (version: number | null, publishedAt: string | null) =>
  teamSheetsDoc({ snapshot, version, publishedAt, tournament, teamNumbers: [1, 2, 3], urls, qr });

const footerText = (doc: { footer?: unknown }, page: number, count: number) =>
  JSON.stringify((doc.footer as (p: number, c: number) => Content)(page, count));

/** Contenu de la page d'une équipe / d'un atelier (un bloc par page). */
const pages = (doc: { content: Content }) => doc.content as Content[];

describe("teamSheetsDoc", () => {
  it("une page par équipe, saut de page entre chaque", () => {
    const doc = teamDoc(2, "2026-06-14T07:05:00Z");
    const p = pages(doc);
    expect(p).toHaveLength(3);
    expect((p[0] as { pageBreak?: string }).pageBreak).toBeUndefined();
    expect((p[1] as { pageBreak?: string }).pageBreak).toBe("before");
    expect((p[2] as { pageBreak?: string }).pageBreak).toBe("before");
    expect(JSON.stringify(p[1])).toContain("Équipe n° 2 Équipe 2");
  });

  it("pied : version publiée ou BROUILLON, nom du tournoi, page X/Y", () => {
    const published = footerText(teamDoc(2, "2026-06-14T07:05:00Z"), 2, 3);
    expect(published).toContain("Planning version 2 du 14/06/2026 09:05 · UFO Street Lyon");
    expect(published).toContain("page 2/3");
    const draft = footerText(teamDoc(null, null), 1, 3);
    expect(draft).toContain("BROUILLON · UFO Street Lyon");
    expect(draft).toContain("page 1/3");
  });

  it("en-tête : événement, date, lieu, catégorie ; QR de l'équipe", () => {
    const text = JSON.stringify(pages(teamDoc(2, "2026-06-14T07:05:00Z"))[0]);
    for (const s of ["UFO Street Lyon", "20 juin 2026", "Parc de Gerland", "11-14 ans", "<svg>1</svg>"])
      expect(text).toContain(s);
  });

  it("tableau Tour / Horaire / Terrain / Activité / Adversaire, repos et pauses intercalés", () => {
    const text = JSON.stringify(pages(teamDoc(2, "2026-06-14T07:05:00Z"))[0]);
    for (const s of ["Tour", "Horaire", "Terrain", "Activité", "Adversaire"]) expect(text).toContain(s);
    // Équipe 1 : tour 1 contre 2, goûter, tour 2 au repos, tour 3 contre 3.
    expect(text).toContain("n° 2 Équipe 2");
    expect(text).toContain("Goûter");
    expect(text).toContain("Repos");
    expect(text).toContain("09:00 – 09:10");
    expect(text.indexOf("n° 2 Équipe 2")).toBeLessThan(text.indexOf("Goûter"));
    expect(text.indexOf("Goûter")).toBeLessThan(text.indexOf("Repos"));
  });

  it("aucune donnée de joueur·se", () => {
    const text = JSON.stringify(teamDoc(2, "2026-06-14T07:05:00Z"));
    for (const p of PLAYERS) for (const v of Object.values(p)) expect(text).not.toContain(v);
  });

  it("numéro inconnu ignoré", () => {
    const doc = teamSheetsDoc({ snapshot, version: 2, publishedAt: null, tournament, teamNumbers: [99, 1], urls, qr });
    expect(pages(doc)).toHaveLength(1);
  });
});

describe("workshopSheetsDoc", () => {
  const base = { snapshot, version: 2, publishedAt: "2026-06-14T07:05:00Z", tournament, workshopIds: ["w1", "w2"] };
  const wUrls = { w1: "https://x.test/t/t/atelier/w1", w2: "https://x.test/t/t/atelier/w2" };
  const wQr = { w1: "<svg>w1</svg>", w2: "<svg>w2</svg>" };

  it("une page par atelier ; tableau Tour / Horaire / Équipe A / contre / Équipe B / scores", () => {
    const doc = workshopSheetsDoc({ ...base, urls: wUrls, qr: wQr });
    const p = pages(doc);
    expect(p).toHaveLength(2);
    expect((p[1] as { pageBreak?: string }).pageBreak).toBe("before");
    const text = JSON.stringify(p[0]);
    for (const s of ["Atelier w1", "Terrain w1", "Équipe A", "contre", "Équipe B", "Score", "<svg>w1</svg>"])
      expect(text).toContain(s);
    expect(text).toContain("n° 1 Équipe 1");
    expect(text).toContain("Goûter");
    expect(footerText(doc, 1, 2)).toContain("Planning version 2 du 14/06/2026 09:05 · UFO Street Lyon");
    expect(footerText(doc, 1, 2)).toContain("page 1/2");
  });

  it("fiche publique : aucun éducateur·rice", () => {
    const text = JSON.stringify(workshopSheetsDoc({ ...base, urls: wUrls, qr: wQr }));
    expect(text).not.toContain("Éducateur");
  });

  it("fiche du chargé : éducateur·rices et barème en une ligne", () => {
    const text = JSON.stringify(
      workshopSheetsDoc({
        ...base,
        urls: wUrls,
        qr: wQr,
        educators: { w1: "Samia, Hugo" },
        ruleSummary: { w1: "Victoire 4 pts · nul 2 pts · défaite 2 pts" },
      }),
    );
    expect(text).toContain("Éducateur·rices : Samia, Hugo");
    expect(text).toContain("Barème : Victoire 4 pts · nul 2 pts · défaite 2 pts");
  });

  it("aucune donnée de joueur·se", () => {
    const text = JSON.stringify(workshopSheetsDoc({ ...base, urls: wUrls, qr: wQr }));
    for (const p of PLAYERS) for (const v of Object.values(p)) expect(text).not.toContain(v);
  });
});

describe("sous-ensembles pour les pages publiques", () => {
  it("le parcours d'une équipe est identique sur le sous-ensemble", () => {
    const sub = teamSubset(snapshot, 1);
    expect(sub.teams.map((t) => t.number).sort()).toEqual([1, 2, 3]);
    const full = JSON.stringify(
      teamSheetsDoc({ snapshot, version: 2, publishedAt: null, tournament, teamNumbers: [1], urls, qr }),
    );
    const part = JSON.stringify(
      teamSheetsDoc({ snapshot: sub, version: 2, publishedAt: null, tournament, teamNumbers: [1], urls, qr }),
    );
    expect(part).toBe(full);
  });

  it("la fiche d'un atelier est identique sur le sous-ensemble", () => {
    const sub = workshopSubset(snapshot, "w2");
    expect(sub.matches).toHaveLength(1);
    const args = { version: 2, publishedAt: null, tournament, workshopIds: ["w2"], urls: {}, qr: {} };
    expect(JSON.stringify(workshopSheetsDoc({ ...args, snapshot: sub }))).toBe(
      JSON.stringify(workshopSheetsDoc({ ...args, snapshot })),
    );
  });
});

describe("footer", () => {
  it("texte du pied commun : devise à gauche, version et tournoi au centre, page à droite", () => {
    expect(footer("BROUILLON", "T")(1, 2, { width: 595, height: 842, orientation: "portrait" })).toMatchObject({
      columns: [{ text: "Fais vivre le ballon" }, { text: "BROUILLON · T" }, { text: "page 1/2" }],
    });
  });
});

describe("timeRange", () => {
  it("début – fin ; l'heure seule pour un bloc sans durée", () => {
    expect(timeRange("2026-06-20T09:00:00+02:00", "2026-06-20T09:10:00+02:00")).toBe("09:00 – 09:10");
    expect(timeRange("2026-06-20T09:30:00+02:00", "2026-06-20T09:30:00+02:00")).toBe("09:30");
  });
});

describe("pdfFileName", () => {
  it("sans accent ni espace", () => {
    expect(pdfFileName("Fiches d'atelier", "Tournoi d'Été")).toBe("fiches-d-atelier-tournoi-d-ete.pdf");
    expect(pdfFileName("", "")).toBe("planning.pdf");
  });
});

describe("scoringRuleSummary", () => {
  it("résume chaque barème en une ligne", () => {
    expect(scoringRuleSummary({ type: "versus", win: 4, draw: 2, loss: 1 })).toBe(
      "Victoire 4 pts · nul 2 pts · défaite 1 pt",
    );
    expect(scoringRuleSummary({ type: "ranking", places: [6, 4, 3], others: 2 })).toBe(
      "1re place 6 pts · 2e 4 pts · 3e 3 pts · autres 2 pts",
    );
    expect(scoringRuleSummary({ type: "contract", fulfilled: 6, failed: 0 })).toBe(
      "Contrat rempli 6 pts · non rempli 0 pt",
    );
    expect(scoringRuleSummary(null)).toBe("");
  });
});

// Deux jours : trio et repos au tour 1, rupture en passages (heure par équipe), tour 2 le lendemain.
const draft2: ScheduleDraft = {
  settings: { scenario: "split_two_days", oddTeamMode: "trio", seed: 1 },
  roundMinutes: 10,
  days: [
    { dayIndex: 1, date: "2026-06-20", startTime: "09:00", targetEndTime: null, roundCount: 1, categoryIds: null },
    { dayIndex: 2, date: "2026-06-21", startTime: "09:00", targetEndTime: null, roundCount: 1, categoryIds: null },
  ],
  breaks: [
    {
      dayIndex: 1,
      afterRound: 1,
      kind: "rupture",
      label: "Talent",
      minutes: 20,
      workshopId: "wr",
      ruptureFormat: "passages",
      sortOrder: 0,
    },
  ],
  matches: [
    { phase: "rotation", round: 1, workshopId: "w1", groupId: "cA", teams: [pt(1, 1), pt(2, 2), pt(3, 3)] },
    { phase: "rotation", round: 2, workshopId: "w2", groupId: "cA", teams: [pt(1, 1), pt(4, 2)] },
    {
      phase: "rupture",
      breakIndex: 0,
      workshopId: "wr",
      groupId: "cA",
      teams: [
        { ...pt(1, 1), plannedAt: "2026-06-20T09:10:00+02:00" },
        { ...pt(2, 2), plannedAt: "2026-06-20T09:17:00+02:00" },
      ],
    },
  ],
};
const snapshot2 = publishedScheduleSchema.parse({
  version: 1,
  publishedAt: "2026-06-14T07:05:00Z",
  snapshot: buildSnapshot(draft2, {
    tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-21" },
    teams: [team(1, "cA"), team(2, "cA"), team(3, "cA"), team(4, "cA")],
    workshops: [workshop("w1"), workshop("w2"), workshop("wr", { inRotation: false, isRupture: true })],
    categories: [{ id: "cA", label: "11-14 ans" }],
    groups: [],
    generatedAt: "2026-06-14T07:00:00.000Z",
  }),
}).snapshot;

/** Lignes du tableau de la page i, en texte (cellules fusionnées : chaîne vide). */
const rows = (doc: { content: Content }, i: number) => {
  // stack : en-tête de logos, bandeau (catégorie ou terrain, QR), tableau.
  const page = pages(doc)[i] as { stack: [unknown, unknown, { table: { body: unknown[][] } }] };
  return page.stack[2].table.body.map((row) =>
    row.map((c) => (typeof c === "string" ? c : String((c as { text?: unknown }).text ?? ""))),
  );
};

describe("passages, trio, repos, pas de rencontre, plusieurs jours", () => {
  const common = { snapshot: snapshot2, version: 1, publishedAt: null, tournament, urls: {}, qr: {} };

  it("feuille d'équipe", () => {
    const doc = teamSheetsDoc({ ...common, teamNumbers: [1, 4] });
    const day1 = ["Jour 1 · samedi 20 juin 2026", "", "", "", ""];
    const day2 = ["Jour 2 · dimanche 21 juin 2026", "", "", "", ""];
    // Équipe 1 : trio (deux adversaires), passage avec son heure, jour 2.
    expect(rows(doc, 0)).toEqual([
      ["Tour", "Horaire", "Terrain", "Activité", "Adversaire"],
      day1,
      ["Tour 1", "09:00 – 09:10", "Terrain w1", "Atelier w1", "n° 2 Équipe 2\nn° 3 Équipe 3"],
      ["Rupture : Talent", "09:10 – 09:30", "Terrain wr", "Atelier wr", "Passage n° 1 à 09:10"],
      day2,
      ["Tour 2", "09:00 – 09:10", "Terrain w2", "Atelier w2", "n° 4 Équipe 4"],
    ]);
    // Équipe 4 : repos au tour 1 et pendant les passages.
    expect(rows(doc, 1)).toEqual([
      ["Tour", "Horaire", "Terrain", "Activité", "Adversaire"],
      day1,
      ["Tour 1", "09:00 – 09:10", "—", "Repos", ""],
      ["Rupture : Talent", "09:10 – 09:30", "—", "Repos", ""],
      day2,
      ["Tour 2", "09:00 – 09:10", "Terrain w2", "Atelier w2", "n° 1 Équipe 1"],
    ]);
    // L'intertitre de jour couvre toute la largeur.
    const body = (pages(doc)[0] as { stack: [unknown, unknown, { table: { body: { colSpan?: number }[][] } }] }).stack[2].table
      .body;
    expect(body[1][0].colSpan).toBe(5);
  });

  it("fiche d'atelier", () => {
    const doc = workshopSheetsDoc({ ...common, workshopIds: ["w1", "wr"] });
    const head = ["Tour", "Horaire", "Équipe A", "contre", "Équipe B", "Score A", "Score B"];
    const day1 = ["Jour 1 · samedi 20 juin 2026", "", "", "", "", "", ""];
    const day2 = ["Jour 2 · dimanche 21 juin 2026", "", "", "", "", "", ""];
    const none = (tour: string, when: string) => [tour, when, "Pas de rencontre", "", "", "", ""];
    // w1 : trio (deux équipes B), pause intercalée, pas de rencontre le jour 2.
    expect(rows(doc, 0)).toEqual([
      head,
      day1,
      ["Tour 1", "09:00 – 09:10", "n° 1 Équipe 1", "contre", "n° 2 Équipe 2\nn° 3 Équipe 3", " ", " "],
      ["", "09:10 – 09:30", "Rupture : Talent", "", "", "", ""],
      day2,
      none("Tour 2", "09:00 – 09:10"),
    ]);
    // wr : passages, une ligne par équipe avec son heure et une case de score.
    expect(rows(doc, 1)).toEqual([
      head,
      day1,
      none("Tour 1", "09:00 – 09:10"),
      ["Rupture : Talent", "09:10", "n° 1 Équipe 1", "", "", " ", ""],
      ["Rupture : Talent", "09:17", "n° 2 Équipe 2", "", "", " ", ""],
      day2,
      none("Tour 2", "09:00 – 09:10"),
    ]);
    const body = (pages(doc)[0] as { stack: [unknown, unknown, { table: { body: { colSpan?: number }[][] } }] }).stack[2].table
      .body;
    expect(body[1][0].colSpan).toBe(7);
  });

  it("atelier d'une rupture « toutes ensemble » (sans rencontre) : la fiche existe et liste le créneau", () => {
    const together = publishedScheduleSchema.parse({
      version: 1,
      publishedAt: "2026-06-14T07:05:00Z",
      snapshot: buildSnapshot(
        {
          ...draft2,
          breaks: [{ ...draft2.breaks[0], ruptureFormat: "together" }],
          matches: draft2.matches.slice(0, 2),
        },
        {
          tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-21" },
          teams: [team(1, "cA"), team(2, "cA"), team(3, "cA"), team(4, "cA")],
          workshops: [workshop("w1"), workshop("w2"), workshop("wr", { inRotation: false, isRupture: true })],
          categories: [{ id: "cA", label: "11-14 ans" }],
          groups: [],
          generatedAt: "2026-06-14T07:00:00.000Z",
        },
      ),
    }).snapshot;
    const doc = workshopSheetsDoc({
      snapshot: workshopSubset(together, "wr"),
      version: 1,
      publishedAt: null,
      tournament,
      workshopIds: ["wr"],
      urls: {},
      qr: {},
    });
    expect(pages(doc)).toHaveLength(1);
    const body = rows(doc, 0);
    expect(body).toContainEqual(["Rupture : Talent", "09:10 – 09:30", "Toutes les équipes", "", "", "", ""]);
  });
});

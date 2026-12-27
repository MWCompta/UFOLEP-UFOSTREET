import { describe, expect, it } from "vitest";
import type { StandingRow } from "@/domain/ranking/standings";
import type { PublicFinalMatch, PublicFinalPeriod, PublicFinals, PublicFinalsCategory } from "@/lib/finals/schemas";
import type { PublicLive } from "@/lib/live/schemas";
import {
  finalPeriodJustEnded,
  finalsScreenView,
  nextEvent,
  podiumRows,
  recentScreenResults,
  screenViews,
  type ScreenTimelineEntry,
} from "@/lib/live/screen-views";

const row = (rank: number, i: number): StandingRow => ({
  rank,
  teamId: `t${i}`,
  number: i,
  name: `Équipe ${i}`,
  categoryId: "c",
  points: 0,
  bonus: 0,
  played: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  goalDiff: 0,
  goalsFor: 0,
  forfeit: false,
});
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1, i + 1));

describe("screenViews", () => {
  it("une vue par page de classement de chaque catégorie, puis derniers résultats et prochain évènement", () => {
    const views = screenViews({
      groups: [
        { id: "A", label: "11-14" },
        { id: "B", label: "15-17" },
      ],
      standings: { A: rows(14), B: rows(6) },
      rowsPerPage: 10,
    });
    expect(views).toEqual([
      { kind: "standings", groupId: "A", page: 1, pages: 2 },
      { kind: "standings", groupId: "A", page: 2, pages: 2 },
      { kind: "standings", groupId: "B", page: 1, pages: 1 },
      { kind: "recent" },
      { kind: "challenges" },
      { kind: "next" },
    ]);
  });

  it("défis du tournoi juste avant le prochain évènement", () => {
    const views = screenViews({ groups: [{ id: "A", label: "x" }], standings: { A: rows(3) }, rowsPerPage: 10 });
    expect(views.slice(-3)).toEqual([{ kind: "recent" }, { kind: "challenges" }, { kind: "next" }]);
  });

  it("groupe vide (ou absent du classement) ignoré", () => {
    const views = screenViews({
      groups: [
        { id: "A", label: "11-14" },
        { id: "B", label: "15-17" },
        { id: "C", label: "18+" },
      ],
      standings: { A: [], B: rows(10) },
      rowsPerPage: 10,
    });
    expect(views).toEqual([
      { kind: "standings", groupId: "B", page: 1, pages: 1 },
      { kind: "recent" },
      { kind: "challenges" },
      { kind: "next" },
    ]);
  });

  it("groupe fusionné : une vue par page du tableau du groupe", () => {
    const views = screenViews({
      groups: [
        { id: "g", label: "Mixte + Féminine" },
        { id: "u15", label: "U15" },
      ],
      standings: { g: rows(12), u15: rows(3) },
      rowsPerPage: 10,
    });
    expect(views.filter((v) => v.kind === "standings")).toEqual([
      { kind: "standings", groupId: "g", page: 1, pages: 2 },
      { kind: "standings", groupId: "g", page: 2, pages: 2 },
      { kind: "standings", groupId: "u15", page: 1, pages: 1 },
    ]);
  });

  it("classement pas encore lu : derniers résultats, défis du tournoi et prochain évènement seulement", () => {
    expect(screenViews({ groups: [{ id: "A", label: "x" }], standings: {}, rowsPerPage: 10 })).toEqual([
      { kind: "recent" },
      { kind: "challenges" },
      { kind: "next" },
    ]);
  });
});

describe("podiumRows", () => {
  it("rang ≤ 3 de chaque catégorie, ex æquo à la 3e place inclus", () => {
    const a = [row(1, 1), row(2, 2), row(3, 3), row(3, 4), row(5, 5)];
    const b = [row(1, 6), row(1, 7)];
    const podium = podiumRows({ A: a, B: b, C: [] });
    expect(podium.A.map((r) => r.teamId)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(podium.A).toHaveLength(4);
    expect(podium.B.map((r) => r.teamId)).toEqual(["t6", "t7"]);
    expect(podium.C).toEqual([]);
  });

  it("groupe fusionné jusqu'à la fin : un podium du groupe, catégorie de chaque équipe", () => {
    const g = [
      { ...row(1, 1), categoryId: "mixte" },
      { ...row(2, 2), categoryId: "feminine" },
      { ...row(3, 3), categoryId: "mixte" },
    ];
    const podium = podiumRows({ g }, null, [], [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: true }]);
    expect(Object.keys(podium)).toEqual(["g"]);
    expect(podium.g.map((r) => [r.teamId, r.label, r.categoryId])).toEqual([
      ["t1", "1er", "mixte"],
      ["t2", "2e", "feminine"],
      ["t3", "3e", "mixte"],
    ]);
  });

  it("groupe fusionné en première phase seulement : un podium par catégorie, rangs dans la catégorie", () => {
    const g = [1, 2, 3, 4, 5].map((i) => ({ ...row(i, i), categoryId: i % 2 ? "mixte" : "feminine" }));
    const podium = podiumRows({ g }, null, [], [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: false }]);
    expect(Object.keys(podium)).toEqual(["mixte", "feminine"]);
    expect(podium.mixte.map((r) => `${r.teamId}:${r.place}`)).toEqual(["t1:1", "t3:2", "t5:3"]);
    expect(podium.feminine.map((r) => `${r.teamId}:${r.place}`)).toEqual(["t2:1", "t4:2"]);
  });
});

type R = Parameters<typeof recentScreenResults>[0]["results"][number];
const result = (matchId: string, workshopId: string, round: number, updatedAt: string): R => ({
  matchId,
  phase: "rotation",
  round,
  breakIndex: null,
  workshopId,
  groupId: "A",
  updatedAt,
  teams: [],
});

describe("recentScreenResults", () => {
  const slotStart = (r: R) => `2026-12-19T0${r.round}:00:00Z`;
  it("plus récents d'abord (créneau puis saisie), ateliers fermés exclus, limités", () => {
    const list = recentScreenResults({
      results: [
        result("m1", "w1", 1, "2026-12-19T09:00:00Z"),
        result("m2", "w2", 2, "2026-12-19T09:10:00Z"),
        result("m3", "w1", 2, "2026-12-19T09:20:00Z"),
        result("m4", "w3", 3, "2026-12-19T09:00:00Z"),
      ],
      closedWorkshopIds: ["w3"],
      slotStart,
      limit: 2,
    });
    expect(list.map((r) => r.matchId)).toEqual(["m3", "m2"]);
  });
});

describe("nextEvent", () => {
  const timeline: ScreenTimelineEntry[] = [
    {
      dayIndex: 0,
      round: 1,
      breakIndex: null,
      label: "Tour 1",
      start: "2026-12-19T09:00:00Z",
      end: "2026-12-19T09:15:00Z",
    },
    {
      dayIndex: 0,
      round: 2,
      breakIndex: null,
      label: "Tour 2",
      start: "2026-12-19T09:15:00Z",
      end: "2026-12-19T09:30:00Z",
    },
    {
      dayIndex: 0,
      round: null,
      breakIndex: 0,
      label: "Repas",
      start: "2026-12-19T09:30:00Z",
      end: "2026-12-19T10:30:00Z",
    },
  ];
  const r1 = { dayIndex: 0, kind: "round" as const, round: 1, breakIndex: null };
  const r2 = { dayIndex: 0, kind: "round" as const, round: 2, breakIndex: null };

  it("avant tout lancement : le premier créneau, à l'heure prévue", () => {
    const next = nextEvent({ timeline, delays: [], launched: [], now: new Date("2026-12-19T08:00:00Z") });
    expect(next).toEqual({
      label: "Tour 1",
      dayIndex: 0,
      start: "2026-12-19T09:00:00Z",
      plannedStart: "2026-12-19T09:00:00Z",
    });
  });

  it("premier créneau non lancé dont la fin (décalée) n'est pas passée, heure décalée du retard", () => {
    const next = nextEvent({
      timeline,
      delays: [{ dayIndex: 0, seconds: 600, fromStart: "2026-12-19T09:15:00Z" }],
      launched: [r1],
      now: new Date("2026-12-19T09:12:00Z"),
    });
    expect(next?.label).toBe("Tour 2");
    expect(Date.parse(next!.start)).toBe(Date.parse("2026-12-19T09:25:00Z"));
    expect(next?.plannedStart).toBe("2026-12-19T09:15:00Z");
  });

  it("créneau sauté et déjà fini : ignoré ; plus rien : null", () => {
    expect(nextEvent({ timeline, delays: [], launched: [r2], now: new Date("2026-12-19T09:20:00Z") })?.label).toBe(
      "Repas",
    );
    expect(nextEvent({ timeline, delays: [], launched: [], now: new Date("2026-12-19T11:00:00Z") })).toBeNull();
  });
});

describe("phase finale à l'écran", () => {
  const period = (idx: number, p: Partial<PublicFinalPeriod> = {}): PublicFinalPeriod => ({
    idx,
    label: "Foot à 5",
    workshopId: null,
    minutes: 6,
    mode: "score",
    extra: false,
    scoreA: null,
    scoreB: null,
    winnerSide: null,
    launchedAt: null,
    entered: false,
    ...p,
  });
  const match = (idx: number, p: Partial<PublicFinalMatch> = {}): PublicFinalMatch => ({
    id: `m${idx}`,
    idx,
    round: 1,
    stage: "main",
    label: `Demi-finale ${idx + 1}`,
    teamA: `a${idx}`,
    teamB: `b${idx}`,
    sourceA: { kind: "seed", seed: 1 },
    sourceB: { kind: "seed", seed: 2 },
    places: null,
    winner: null,
    decidedBy: null,
    forfeitTeam: null,
    shootoutA: null,
    shootoutB: null,
    done: false,
    periods: [period(0)],
    ...p,
  });
  const cat = (categoryId: string, matches: PublicFinalMatch[]): PublicFinalsCategory => ({
    categoryId,
    unitId: categoryId,
    label: categoryId,
    seeds: [],
    matches,
  });
  const finals = (categories: PublicFinalsCategory[]): PublicFinals => ({
    seeding: "ranking",
    versus: { win: 3, draw: 1, loss: 0, tieCountsAsWin: false },
    groups: [],
    categories,
  });
  const live = (state: Partial<PublicLive["state"]>): PublicLive =>
    ({
      state: {
        status: "idle",
        slot: null,
        startedAt: null,
        pausedAt: null,
        pausedSeconds: 0,
        playSeconds: 0,
        slotSeconds: 0,
        finalSlots: [],
        ...state,
      },
    }) as unknown as PublicLive;
  const finalSlot = { dayIndex: 1, kind: "final", round: null, breakIndex: null } as const;

  it("créneau final en cours : ses rencontres, dans l'ordre des créneaux", () => {
    const f = finals([cat("A", [match(0), match(1)]), cat("B", [match(2)])]);
    const v = finalsScreenView(
      f,
      live({
        status: "running",
        slot: finalSlot,
        finalSlots: [
          { matchId: "m2", idx: 0 },
          { matchId: "m0", idx: 0 },
        ],
      }),
    );
    expect(v?.mode).toBe("live");
    expect(v?.mode === "live" && v.matches.map((m) => m.id)).toEqual(["m2", "m0"]);
  });

  it("créneau final en pause : ses rencontres restent affichées", () => {
    const f = finals([cat("A", [match(0), match(1)])]);
    const v = finalsScreenView(f, live({ status: "paused", slot: finalSlot, finalSlots: [{ matchId: "m1", idx: 0 }] }));
    expect(v?.mode === "live" && v.matches.map((m) => m.id)).toEqual(["m1"]);
  });

  it("créneau final en cours dont les rencontres sont introuvables : tableau", () => {
    const f = finals([cat("A", [match(0)])]);
    const v = finalsScreenView(f, live({ status: "running", slot: finalSlot, finalSlots: [{ matchId: "zz", idx: 0 }] }));
    expect(v).toEqual({ mode: "bracket", categoryId: "A" });
  });

  it("aucun créneau final : tableau de la première catégorie non terminée", () => {
    const f = finals([cat("A", [match(0, { done: true, winner: "a0" })]), cat("B", [match(1)]), cat("C", [match(2)])]);
    expect(finalsScreenView(f, live({ status: "idle" }))).toEqual({ mode: "bracket", categoryId: "B" });
  });

  it("créneau final terminé et toutes les catégories finies : tableau de la dernière", () => {
    const f = finals([
      cat("A", [match(0, { done: true, winner: "a0" })]),
      cat("B", [match(1, { done: true, winner: "a1" })]),
    ]);
    expect(finalsScreenView(f, live({ status: "over", slot: finalSlot }))).toEqual({
      mode: "bracket",
      categoryId: "B",
    });
  });

  it("aucune catégorie qualifiée : null (retour à la rotation)", () => {
    expect(finalsScreenView(finals([cat("A", [])]), live({}))).toBeNull();
  });

  it("alerte de fin de période : 10 s après la fin d'un créneau final, jamais pour un tour", () => {
    const state = live({
      status: "running",
      slot: finalSlot,
      startedAt: "2026-12-23T10:00:00Z",
      slotSeconds: 360,
      pausedSeconds: 60,
    }).state;
    expect(finalPeriodJustEnded(state, new Date("2026-12-23T10:06:30Z"))).toBe(false);
    expect(finalPeriodJustEnded(state, new Date("2026-12-23T10:07:05Z"))).toBe(true);
    expect(finalPeriodJustEnded(state, new Date("2026-12-23T10:07:20Z"))).toBe(false);
    const round = { ...state, slot: { ...finalSlot, kind: "round" as const, round: 1 } };
    expect(finalPeriodJustEnded(round, new Date("2026-12-23T10:07:05Z"))).toBe(false);
  });

  it("podium final : deux 3e ex æquo ; préliminaire tant que la catégorie n'est pas terminée", () => {
    // Demi-finales sans petite finale : les deux perdants partagent la 3e place.
    const prelim = [row(1, 1), row(2, 2), row(3, 3), row(4, 4)];
    const m = (idx: number, p: Partial<PublicFinalMatch>) =>
      match(idx, { done: true, periods: [period(0, { scoreA: 2, scoreB: 0, entered: true })], ...p });
    const done = cat("A", [
      m(0, { teamA: "t1", teamB: "t4", winner: "t1", round: 1 }),
      m(1, { teamA: "t2", teamB: "t3", winner: "t2", round: 1 }),
      m(2, { teamA: "t1", teamB: "t2", winner: "t1", round: 2, places: [1, 2] }),
    ]);
    done.seeds = [1, 2, 3, 4].map((n) => ({ seed: n, teamId: `t${n}`, prelimRank: n, categoryId: done.categoryId }));
    const final = podiumRows({ A: prelim }, finals([done]));
    expect(final.A.map((r) => r.label)).toEqual(["1er", "2e", "3e ex æquo", "3e ex æquo"]);
    expect(final.A.map((r) => r.teamId)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(final.A.every((r) => r.points === null)).toBe(true);
    const inProgress = cat("A", [match(0)]);
    expect(podiumRows({ A: prelim }, finals([inProgress])).A.map((r) => r.label)).toEqual(["1er", "2e", "3e"]);
  });
});

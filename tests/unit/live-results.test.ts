import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startLiveResults, type LiveResultsState, type LiveResultsDocument } from "@/lib/results/live";
import { shiftSnapshot } from "@/domain/live/shift";
import { computeStandings, REST_POINTS, type ResultRow } from "@/domain/ranking/standings";
import { shiftStandingsSnapshot, standingsSnapshot } from "@/lib/results/public-standings";
import { publishedScheduleSchema } from "@/lib/schedule/published";
import { snapshot as fixtureSnapshot } from "../fixtures/ranking-snapshot";

const payload = (points: number) => ({
  results: [
    {
      matchId: "m1",
      phase: "rotation",
      round: 1,
      breakIndex: null,
      workshopId: "w1",
      categoryId: "c1",
      updatedAt: "2026-12-19T09:00:00+00:00",
      teams: [
        {
          teamId: "t1",
          score: 2,
          points,
          outcome: "win",
          goalsFor: 2,
          goalsAgainst: 0,
          forfeit: false,
          card: null,
        },
      ],
    },
  ],
  story: [],
  teamStatus: { t1: "present" },
  forfeitSince: {},
  draws: {},
  forfeits: [],
  classicWorkshopIds: [],
  tieBreakers: ["points"],
  bonus: {},
});

type Reply = { data: unknown; error: unknown };

/** Document simulé : visibilité et écouteurs `visibilitychange`. */
function fakeDocument() {
  const listeners = new Set<() => void>();
  const doc: LiveResultsDocument & { setHidden(h: boolean): void } = {
    hidden: false,
    addEventListener: (_type, fn) => listeners.add(fn),
    removeEventListener: (_type, fn) => listeners.delete(fn),
    setHidden(h) {
      doc.hidden = h;
      for (const fn of listeners) fn();
    },
  };
  return { doc, listeners };
}

function setup(replies: (Reply | Promise<Reply> | Error)[]) {
  const { doc, listeners } = fakeDocument();
  const states: LiveResultsState[] = [];
  const fetch = vi.fn(async () => {
    const next = replies.length > 1 ? replies.shift()! : replies[0];
    if (next instanceof Error) throw next;
    return next;
  });
  const stop = startLiveResults({ fetch, onState: (s) => states.push(s), intervalMs: 10_000, document: doc });
  const last = () => states[states.length - 1];
  return { doc, listeners, fetch, stop, states, last };
}

/** Laisse s'exécuter les promesses en attente (réponses simulées). */
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("startLiveResults (useLiveResults)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("premier chargement immédiat, puis rafraîchissement toutes les 10 s", async () => {
    const t = setup([
      { data: payload(4), error: null },
      { data: payload(7), error: null },
    ]);
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.last().results?.results[0].teams[0].points).toBe(4);
    expect(t.last().stale).toBe(false);
    expect(t.last().refreshedAt?.toISOString()).toBe("2026-12-19T10:00:00.000Z");

    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.fetch).toHaveBeenCalledTimes(2);
    expect(t.last().results?.results[0].teams[0].points).toBe(7);
    expect(t.last().refreshedAt?.toISOString()).toBe("2026-12-19T10:00:10.000Z");
    t.stop();
  });

  it("sans intervalle : une seule lecture, ni périodique ni au retour sur l'onglet", async () => {
    const { doc, listeners } = fakeDocument();
    const fetch = vi.fn(async () => ({ data: payload(3), error: null }));
    const stop = startLiveResults({ fetch, onState: () => {}, intervalMs: null, document: doc });
    await vi.advanceTimersByTimeAsync(60_000);
    doc.setHidden(true);
    doc.setHidden(false);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    stop();
    expect(listeners.size).toBe(0);
  });

  it("erreur réseau : données précédentes gardées, indicateur levé, puis rétabli", async () => {
    const t = setup([
      { data: payload(4), error: null },
      new TypeError("Failed to fetch"),
      { data: null, error: { message: "boom", code: "500" } },
      { data: payload(9), error: null },
    ]);
    await flush();
    const first = t.last();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.last().stale).toBe(true);
    expect(t.last().results).toBe(first.results);
    expect(t.last().refreshedAt).toEqual(first.refreshedAt);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.last().stale).toBe(true);
    expect(t.last().results).toBe(first.results);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.last().stale).toBe(false);
    expect(t.last().results?.results[0].teams[0].points).toBe(9);
    t.stop();
  });

  it("réponse invalide (zod) : ignorée, données et heure inchangées, indicateur levé", async () => {
    const t = setup([
      { data: payload(4), error: null },
      { data: { results: "nope" }, error: null },
    ]);
    await flush();
    const first = t.last();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.last().results).toBe(first.results);
    expect(t.last().refreshedAt).toEqual(first.refreshedAt);
    expect(t.last().stale).toBe(true);
    t.stop();
  });

  it("réponse vide (null : planning dépublié) : ignorée, données et heure inchangées, indicateur levé", async () => {
    const t = setup([
      { data: payload(4), error: null },
      { data: null, error: null },
    ]);
    await flush();
    const first = t.last();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.last().results).toBe(first.results);
    expect(t.last().refreshedAt).toEqual(first.refreshedAt);
    expect(t.last().stale).toBe(true);
    t.stop();
  });

  it("première lecture en échec : aucune donnée, indicateur levé", async () => {
    const t = setup([new TypeError("Failed to fetch")]);
    await flush();
    expect(t.last()).toEqual({ results: null, stale: true, refreshedAt: null });
    t.stop();
  });

  it("onglet caché : pas de lecture ; relecture au retour sur l'onglet", async () => {
    const t = setup([{ data: payload(4), error: null }]);
    await flush();
    t.doc.setHidden(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    t.doc.setHidden(false);
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(2);
    t.stop();
  });

  it("lecture en cours : le tour périodique est sauté ; seule la dernière réponse lancée compte", async () => {
    let release!: (r: Reply) => void;
    const slow = new Promise<Reply>((resolve) => (release = resolve));
    const t = setup([{ data: payload(4), error: null }, slow, { data: payload(8), error: null }]);
    await flush();
    await vi.advanceTimersByTimeAsync(10_000); // lecture lente lancée
    expect(t.fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000); // sautée : lecture en cours
    expect(t.fetch).toHaveBeenCalledTimes(2);
    t.doc.setHidden(false); // retour sur l'onglet : lecture forcée
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(3);
    expect(t.last().results?.results[0].teams[0].points).toBe(8);
    release({ data: payload(5), error: null }); // réponse dépassée : ignorée
    await flush();
    expect(t.last().results?.results[0].teams[0].points).toBe(8);
    t.stop();
  });

  it("refresh() relit tout de suite (signal temps réel de l'écran géant) ; sans effet après l'arrêt", async () => {
    const t = setup([
      { data: payload(4), error: null },
      { data: payload(6), error: null },
    ]);
    await flush();
    t.stop.refresh();
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(2);
    expect(t.last().results?.results[0].teams[0].points).toBe(6);
    t.stop();
    t.stop.refresh();
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(2);
  });

  it("arrêt : plus de lecture, écouteur retiré, réponse tardive ignorée", async () => {
    let release!: (r: Reply) => void;
    const slow = new Promise<Reply>((resolve) => (release = resolve));
    const t = setup([slow]);
    t.stop();
    expect(t.listeners.size).toBe(0);
    release({ data: payload(4), error: null });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.states).toEqual([]);
  });
});

describe("standingsSnapshot", () => {
  // Instantané tel que `loadPublicSchedule` le contrôle (publishedScheduleSchema).
  const parsed = publishedScheduleSchema.parse({ version: 1, publishedAt: "x", snapshot: fixtureSnapshot }).snapshot;

  it("le schéma public garde les horaires des tours (fin seulement)", () => {
    expect(parsed.rounds?.[0]).toEqual({ round: 1, dayIndex: 1, end: "2026-06-20T09:10:00+02:00" });
  });

  it("ne garde que ce que le classement lit (rotation, tours, équipes, catégories)", () => {
    const s = standingsSnapshot(parsed);
    expect(Object.keys(s).sort()).toEqual(["categories", "days", "matches", "rounds", "teams"]);
    expect(fixtureSnapshot.matches.some((m) => m.phase === "rupture")).toBe(true);
    expect(s.matches.every((m) => m.phase === "rotation")).toBe(true);
    expect(s.matches[0]).toEqual({
      phase: "rotation",
      round: 1,
      groupId: "cA",
      teams: [{ teamId: "t1" }, { teamId: "t2" }],
    });
    expect(s.rounds[0]).toEqual({
      round: 1,
      dayIndex: 1,
      start: "2026-06-20T09:00:00+02:00",
      end: "2026-06-20T09:10:00+02:00",
    });
    expect(s.days[0]).toEqual({ dayIndex: 1, categoryIds: null });
    expect(s.teams[0]).toEqual({ teamId: "t1", number: 1, name: "Équipe 1", categoryId: "cA" });
  });

  it("donne le même classement que l'instantané complet (repos compris)", () => {
    const base = {
      results: [],
      story: [],
      teamStatus: Object.fromEntries(fixtureSnapshot.teams.map((t) => [t.teamId, "present" as const])),
      forfeitSince: {},
      draws: {},
      classicWorkshopIds: [],
      tieBreakers: ["points" as const],
      restPoints: REST_POINTS,
      now: new Date("2026-06-22T00:00:00+02:00"),
    };
    expect(computeStandings({ ...base, snapshot: standingsSnapshot(parsed) })).toEqual(
      computeStandings({ ...base, snapshot: fixtureSnapshot }),
    );
  });

  it("retard : la fin des tours (repos) est décalée comme dans l'instantané complet ; ateliers fermés neutralisés", () => {
    // Retard de 10 min au jour 1 à partir du tour 2 (09:10) : le tour 2 finit à 09:30 au lieu de 09:20.
    const delays = [{ dayIndex: 1, seconds: 600, fromStart: "2026-06-20T09:10:00+02:00" }];
    const shifted = shiftStandingsSnapshot(standingsSnapshot(parsed), delays);
    expect(shifted.rounds.map((r) => r.end).slice(0, 3)).toEqual([
      "2026-06-20T09:10:00+02:00",
      "2026-06-20T09:30:00+02:00",
      "2026-06-20T09:40:00+02:00",
    ]);
    expect(shiftStandingsSnapshot(standingsSnapshot(parsed), [])).toEqual(standingsSnapshot(parsed));
    const base = {
      results: payload(3).results.map((r) => ({ ...r, workshopId: "w3", groupId: "cB" })) as ResultRow[],
      story: [],
      teamStatus: Object.fromEntries(fixtureSnapshot.teams.map((t) => [t.teamId, "present" as const])),
      forfeitSince: {},
      draws: {},
      classicWorkshopIds: [],
      tieBreakers: ["points" as const],
      restPoints: REST_POINTS,
      now: new Date("2026-06-20T09:25:00+02:00"),
    };
    // t8 se repose au tour 2 : repos acquis à 09:25 sans retard, pas encore avec.
    const points = (snapshot: Parameters<typeof computeStandings>[0]["snapshot"], closed: string[] = []) =>
      Object.fromEntries(
        Object.values(computeStandings({ ...base, snapshot, closedWorkshopIds: closed }))
          .flat()
          .map((r) => [r.teamId, r.points]),
      );
    const plain = points(standingsSnapshot(parsed));
    const late = points(shifted);
    expect(plain.t8 - late.t8).toBe(REST_POINTS);
    expect(late).toEqual(points(shiftSnapshot(fixtureSnapshot, delays)));
    // Atelier fermé : le résultat saisi sur w3 ne compte plus.
    expect(points(shifted, ["w3"]).t1).toBe(late.t1 - 3);
  });

  it("instantané publié sans horaires de tours : aucun repos, pas d'erreur", () => {
    expect(standingsSnapshot({ ...parsed, rounds: undefined }).rounds).toEqual([]);
  });
});

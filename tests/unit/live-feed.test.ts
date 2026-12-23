import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveState } from "@/domain/live/clock";
import { clockView, delayLabel, formatMmSs, panelActions, slotLabel, type ClockTimeline } from "@/lib/live/display";
import { SIGNAL_DEBOUNCE_MS, startLiveFeed, type LiveFeedState } from "@/lib/live/feed";
import { publicLiveSchema } from "@/lib/live/schemas";
import { RELEASE_DELAY_MS, subscribeLiveSignal, type SignalChannel, type SignalClient } from "@/lib/live/signal";
import type { LiveResultsDocument } from "@/lib/results/live";

/** Réponse de `public_live` telle que Postgres la sérialise. */
const payload = (over: { serverNow?: string; delaySeconds?: number; closed?: string[] } = {}) => ({
  tournamentId: "11111111-1111-1111-1111-111111111111",
  serverNow: over.serverNow ?? "2026-12-19T10:00:00.000000+00:00",
  state: {
    status: "running",
    slot: { dayIndex: 0, kind: "round", round: 1, breakIndex: null },
    startedAt: "2026-12-19T09:55:00.123456+00:00",
    pausedAt: null,
    pausedSeconds: 0,
    playSeconds: 900,
    slotSeconds: 1020,
  },
  launched: [{ dayIndex: 0, kind: "round", round: 1, breakIndex: null }],
  delays: over.delaySeconds
    ? [{ dayIndex: 0, seconds: over.delaySeconds, fromStart: "2026-12-19T09:50:00+00:00" }]
    : [],
  closedWorkshopIds: over.closed ?? [],
  screen: { mode: "rotation", announcement: null },
});

type Reply = { data: unknown; error: unknown };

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

/** Canal simulé : `emit()` envoie un signal ; `cut()` le coupe (plus aucun signal). */
function fakeSignal() {
  let onSignal: (() => void) | null = null;
  const subscribe = vi.fn((fn: () => void) => {
    onSignal = fn;
    return () => {
      onSignal = null;
    };
  });
  return {
    subscribe,
    emit: () => onSignal?.(),
    cut: () => {
      onSignal = null;
    },
    get active() {
      return onSignal !== null;
    },
  };
}

function setup(
  replies: (Reply | Promise<Reply> | Error)[],
  opts: { subscribe?: (fn: () => void) => () => void; latencyMs?: number } = {},
) {
  const { doc, listeners } = fakeDocument();
  const states: LiveFeedState[] = [];
  const fetch = vi.fn(async () => {
    const next = replies.length > 1 ? replies.shift()! : replies[0];
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
    if (next instanceof Error) throw next;
    return next;
  });
  const stop = startLiveFeed({
    fetch,
    onState: (s) => states.push(s),
    intervalMs: 10_000,
    document: doc,
    subscribe: opts.subscribe,
  });
  const last = () => states[states.length - 1];
  return { doc, listeners, fetch, stop, states, last };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const ok = (p = payload()): Reply => ({ data: p, error: null });

describe("publicLiveSchema", () => {
  it("lit la réponse de public_live ; refuse un état inconnu", () => {
    expect(publicLiveSchema.safeParse(payload()).success).toBe(true);
    const idle = { ...payload(), state: { ...payload().state, status: "idle", slot: null, startedAt: null } };
    expect(publicLiveSchema.safeParse(idle).success).toBe(true);
    expect(publicLiveSchema.safeParse({ ...payload(), state: { ...payload().state, status: "nope" } }).success).toBe(
      false,
    );
    expect(publicLiveSchema.safeParse({ ...payload(), serverNow: "pas une date" }).success).toBe(false);
  });
  it("créneau « final » (périodes de phase finale), écran « finals » ; finalSlots absent → []", () => {
    const final = {
      ...payload(),
      state: {
        ...payload().state,
        slot: { dayIndex: 1, kind: "final", round: null, breakIndex: null },
        finalSlots: [{ matchId: "m1", idx: 0 }],
      },
      screen: { mode: "finals", announcement: null },
    };
    const parsed = publicLiveSchema.safeParse(final);
    expect(parsed.success && parsed.data.state.finalSlots).toEqual([{ matchId: "m1", idx: 0 }]);
    const old = publicLiveSchema.safeParse(payload());
    expect(old.success && old.data.state.finalSlots).toEqual([]);
    expect(publicLiveSchema.safeParse({ ...final, screen: { mode: "autre", announcement: null } }).success).toBe(false);
  });
});

describe("startLiveFeed", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-19T10:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("sans subscribe : lecture immédiate puis toutes les intervalMs", async () => {
    const t = setup([ok(payload({ delaySeconds: 60 })), ok(payload({ delaySeconds: 120 }))]);
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(1);
    expect(t.last().live?.delays[0].seconds).toBe(60);
    expect(t.last().stale).toBe(false);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.fetch).toHaveBeenCalledTimes(2);
    expect(t.last().live?.delays[0].seconds).toBe(120);
    t.stop();
  });

  it("mesure l'écart d'horloge à chaque lecture (milieu de l'aller-retour)", async () => {
    // Horloge locale à 09:57:00 ; serveur à 10:00:00.100 au milieu d'un aller-retour de 200 ms.
    vi.setSystemTime(new Date("2026-12-19T09:57:00.000Z"));
    const t = setup([ok(payload({ serverNow: "2026-12-19T10:00:00.100000+00:00" }))], { latencyMs: 200 });
    await vi.advanceTimersByTimeAsync(200);
    expect(t.last().offsetMs).toBe(180_000);
    t.stop();
  });

  it("refresh() : relecture immédiate (action de la table) ; sans effet après l'arrêt", async () => {
    const t = setup([ok(payload({ delaySeconds: 60 })), ok(payload({ delaySeconds: 300 }))]);
    await flush();
    t.stop.refresh();
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(2);
    expect(t.last().live?.delays[0].seconds).toBe(300);
    t.stop();
    t.stop.refresh();
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(2);
  });

  it("signal : une relecture 1 s après ; trois signaux rapprochés : une seule", async () => {
    const s = fakeSignal();
    const t = setup([ok()], { subscribe: s.subscribe });
    await flush();
    expect(s.subscribe).toHaveBeenCalledTimes(1);
    expect(t.fetch).toHaveBeenCalledTimes(1);

    s.emit();
    await vi.advanceTimersByTimeAsync(SIGNAL_DEBOUNCE_MS - 1);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.fetch).toHaveBeenCalledTimes(2);

    s.emit();
    await vi.advanceTimersByTimeAsync(300);
    s.emit();
    await vi.advanceTimersByTimeAsync(300);
    s.emit();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.fetch).toHaveBeenCalledTimes(3);
    t.stop();
  });

  it("Review Focus 5 : canal perdu (plus aucun signal) → la relecture périodique continue et resynchronise", async () => {
    const s = fakeSignal();
    const t = setup([ok(payload({ delaySeconds: 60 })), ok(payload({ delaySeconds: 300 }))], {
      subscribe: s.subscribe,
    });
    await flush();
    s.cut();
    s.emit(); // perdu
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.fetch).toHaveBeenCalledTimes(2);
    expect(t.last().live?.delays[0].seconds).toBe(300);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(t.fetch).toHaveBeenCalledTimes(4);
    t.stop();
  });

  it("réponse invalide ou nulle : dernières données et écart gardés, stale levé", async () => {
    vi.setSystemTime(new Date("2026-12-19T09:57:00.000Z"));
    const t = setup([
      ok(),
      { data: { state: "nope" }, error: null },
      { data: null, error: null },
      new TypeError("Failed to fetch"),
    ]);
    await flush();
    const first = t.last();
    expect(first.offsetMs).toBe(180_000);
    for (let i = 0; i < 3; i++) {
      await vi.advanceTimersByTimeAsync(10_000);
      expect(t.last().live).toBe(first.live);
      expect(t.last().offsetMs).toBe(180_000);
      expect(t.last().refreshedAt).toEqual(first.refreshedAt);
      expect(t.last().stale).toBe(true);
    }
    t.stop();
  });

  it("première lecture en échec : aucune donnée, stale", async () => {
    const t = setup([new TypeError("Failed to fetch")]);
    await flush();
    expect(t.last()).toEqual({ live: null, offsetMs: 0, stale: true, refreshedAt: null });
    t.stop();
  });

  it("onglet caché : ni lecture périodique ni sur signal ; relecture au retour", async () => {
    const s = fakeSignal();
    const t = setup([ok()], { subscribe: s.subscribe });
    await flush();
    t.doc.setHidden(true);
    s.emit();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    t.doc.setHidden(false);
    await flush();
    expect(t.fetch).toHaveBeenCalledTimes(2);
    t.stop();
  });

  it("lecture en cours : tour périodique sauté ; seule la dernière lecture lancée compte", async () => {
    let release!: (r: Reply) => void;
    const slow = new Promise<Reply>((resolve) => (release = resolve));
    const s = fakeSignal();
    const t = setup([ok(), slow, ok(payload({ delaySeconds: 480 }))], { subscribe: s.subscribe });
    await flush();
    await vi.advanceTimersByTimeAsync(10_000); // lecture lente
    await vi.advanceTimersByTimeAsync(10_000); // sautée
    expect(t.fetch).toHaveBeenCalledTimes(2);
    s.emit(); // un signal force la lecture
    await vi.advanceTimersByTimeAsync(SIGNAL_DEBOUNCE_MS);
    expect(t.fetch).toHaveBeenCalledTimes(3);
    expect(t.last().live?.delays[0].seconds).toBe(480);
    release(ok(payload({ delaySeconds: 60 })));
    await flush();
    expect(t.last().live?.delays[0].seconds).toBe(480);
    t.stop();
  });

  it("arrêt : désabonné, relecture en attente annulée, réponse tardive ignorée", async () => {
    const s = fakeSignal();
    const t = setup([ok()], { subscribe: s.subscribe });
    await flush();
    s.emit();
    t.stop();
    expect(s.active).toBe(false);
    expect(t.listeners.size).toBe(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("subscribeLiveSignal", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function fakeClient() {
    const channels: { topic: string; emit(): void; status(s: string): void; removed: boolean }[] = [];
    const client: SignalClient & { channel: ReturnType<typeof vi.fn> } = {
      channel: vi.fn((topic: string) => {
        let cb: () => void = () => {};
        let statusCb: (s: string) => void = () => {};
        const entry = { topic, emit: () => cb(), status: (s: string) => statusCb(s), removed: false };
        channels.push(entry);
        const ch: SignalChannel & { entry: typeof entry } = {
          entry,
          on: (_type, filter, fn) => {
            expect(filter).toEqual({ event: "changed" });
            cb = fn;
            return ch;
          },
          subscribe: (fn) => {
            if (fn) statusCb = fn;
            return ch;
          },
        };
        return ch;
      }),
      removeChannel: (ch) => {
        (ch as unknown as { entry: { removed: boolean } }).entry.removed = true;
      },
    };
    return { client, channels };
  }

  it("canal public tournament:<id>, événement changed ; abonnés partagés, retiré après le dernier", async () => {
    const { client, channels } = fakeClient();
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeLiveSignal(client, "t1", a);
    const offB = subscribeLiveSignal(client, "t1", b);
    expect(client.channel).toHaveBeenCalledTimes(1);
    expect(channels[0].topic).toBe("tournament:t1");
    channels[0].emit();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    channels[0].emit();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    offB();
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS);
    expect(channels[0].removed).toBe(true);
  });

  it("désabonnement suivi d'un réabonnement immédiat (mode strict) : même canal, non retiré", async () => {
    const { client, channels } = fakeClient();
    subscribeLiveSignal(client, "t2", vi.fn())();
    const fn = vi.fn();
    subscribeLiveSignal(client, "t2", fn);
    await vi.advanceTimersByTimeAsync(RELEASE_DELAY_MS * 2);
    expect(client.channel).toHaveBeenCalledTimes(1);
    expect(channels[0].removed).toBe(false);
    channels[0].emit();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("reconnexion après coupure : signal de relecture (pas au premier abonnement)", () => {
    const { client, channels } = fakeClient();
    const fn = vi.fn();
    subscribeLiveSignal(client, "t3", fn);
    channels[0].status("SUBSCRIBED");
    expect(fn).not.toHaveBeenCalled();
    channels[0].status("CHANNEL_ERROR");
    channels[0].status("SUBSCRIBED");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("libellés du chrono et du retard", () => {
  const timeline: ClockTimeline = [
    { dayIndex: 0, round: 1, breakIndex: null, label: "Tour 1" },
    { dayIndex: 0, round: null, breakIndex: 0, label: "Pause déjeuner" },
    { dayIndex: 1, round: 1, breakIndex: null, label: "Tour 1 (J2)" },
  ];
  const running: LiveState = {
    status: "running",
    slot: { dayIndex: 0, kind: "round", round: 1, breakIndex: null },
    startedAt: "2026-12-19T10:00:00Z",
    pausedAt: null,
    pausedSeconds: 0,
    playSeconds: 900,
    slotSeconds: 1020,
  };

  it("delayLabel : retard, avance, rien si nul ; seulement le jour demandé", () => {
    const delays = [
      { dayIndex: 0, seconds: 720, fromStart: "x" },
      { dayIndex: 1, seconds: -300, fromStart: "x" },
    ];
    expect(delayLabel(delays, 0)).toBe("Retard : +12 min");
    expect(delayLabel(delays, 1)).toBe("Avance : 5 min");
    expect(delayLabel(delays, 2)).toBeNull();
    expect(delayLabel([{ dayIndex: 0, seconds: 20, fromStart: "x" }], 0)).toBeNull();
  });

  it("formatMmSs : arrondi à la seconde supérieure", () => {
    expect(formatMmSs(600)).toBe("10:00");
    expect(formatMmSs(59.2)).toBe("01:00");
    expect(formatMmSs(0.4)).toBe("00:01");
    expect(formatMmSs(-3)).toBe("00:00");
  });

  it("slotLabel : libellé du déroulé du bon jour, repli sinon", () => {
    expect(slotLabel(timeline, { dayIndex: 1, kind: "round", round: 1, breakIndex: null })).toBe("Tour 1 (J2)");
    expect(slotLabel(timeline, { dayIndex: 0, kind: "break", round: null, breakIndex: 0 })).toBe("Pause déjeuner");
    expect(slotLabel(timeline, { dayIndex: 0, kind: "round", round: 9, breakIndex: null })).toBe("Tour 9");
    expect(slotLabel(timeline, { dayIndex: 0, kind: "final", round: null, breakIndex: null })).toBe("Phase finale");
  });

  it("clockView : jeu, changement de station, pause, attente", () => {
    expect(clockView(running, timeline, new Date("2026-12-19T10:05:00Z"))).toEqual({
      waiting: false,
      label: "Tour 1",
      phase: "Jeu",
      time: "10:00",
      paused: false,
      playJustEnded: false,
    });
    expect(clockView(running, timeline, new Date("2026-12-19T10:15:05Z"))).toMatchObject({
      phase: "Changement de station",
      time: "01:55",
      playJustEnded: true,
    });
    const paused = { ...running, status: "paused" as const, pausedAt: "2026-12-19T10:01:00Z" };
    expect(clockView(paused, timeline, new Date("2026-12-19T10:09:00Z"))).toMatchObject({
      time: "14:00",
      paused: true,
    });
    const next = { waiting: true, text: "En attente du tour suivant" };
    expect(clockView(running, timeline, new Date("2026-12-19T10:20:00Z"))).toEqual(next);
    expect(clockView({ ...running, status: "over" }, timeline, new Date("2026-12-19T10:05:00Z"))).toEqual(next);
    const idle: LiveState = { ...running, status: "idle", slot: null, startedAt: null };
    expect(clockView(idle, timeline, new Date("2026-12-19T10:05:00Z"))).toEqual({
      waiting: true,
      text: "En attente du lancement",
    });
  });

  it("panelActions : statut et boutons d'après le chrono, pas l'état enregistré", () => {
    const none = { canPause: false, canResume: false, canStop: false, confirmLaunch: false };
    expect(panelActions(null, new Date("2026-12-19T10:05:00Z"))).toEqual({ status: "idle", ...none });
    expect(panelActions(running, new Date("2026-12-19T10:05:00Z"))).toEqual({
      status: "running",
      canPause: true,
      canResume: false,
      canStop: true,
      confirmLaunch: true,
    });
    // Créneau écoulé de lui-même (la base dit encore « running ») : terminé, lancement sans confirmation.
    expect(panelActions(running, new Date("2026-12-19T10:17:00Z"))).toEqual({ status: "over", ...none });
    const paused = { ...running, status: "paused" as const, pausedAt: "2026-12-19T10:01:00Z" };
    expect(panelActions(paused, new Date("2026-12-19T11:00:00Z"))).toEqual({
      status: "paused",
      canPause: false,
      canResume: true,
      canStop: true,
      confirmLaunch: true,
    });
    expect(panelActions({ ...running, status: "over" }, new Date("2026-12-19T10:05:00Z"))).toEqual({
      status: "over",
      ...none,
    });
  });
});

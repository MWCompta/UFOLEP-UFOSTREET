import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startGamificationFeed, type GamificationFeedState } from "@/lib/gamification/feed";

type Deferred<T> = { promise: Promise<T>; resolve: (v: T) => void; reject: (e: Error) => void };
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeDocument() {
  let listener: (() => void) | null = null;
  return {
    hidden: false,
    addEventListener: (_: "visibilitychange", fn: () => void) => {
      listener = fn;
    },
    removeEventListener: () => {
      listener = null;
    },
    show() {
      this.hidden = false;
      listener?.();
    },
    hide() {
      this.hidden = true;
      listener?.();
    },
  };
}

/** Flux avec des lectures pilotées à la main ; `calls` garde l'heure de chaque lecture. */
function start() {
  const schedules: Deferred<string | null>[] = [];
  const datas: Deferred<string | null>[] = [];
  const calls: number[] = [];
  const states: GamificationFeedState<string, string>[] = [];
  const document = fakeDocument();
  const stop = startGamificationFeed<string, string>({
    readSchedule: () => {
      schedules.push(deferred());
      return schedules.at(-1)!.promise;
    },
    readGamification: () => {
      calls.push(Date.now());
      datas.push(deferred());
      return datas.at(-1)!.promise;
    },
    isFinal: (data) => data.startsWith("final"),
    onState: (s) => states.push(s),
    document,
  });
  const answer = async (schedule: string | null, data: string | null) => {
    schedules.at(-1)!.resolve(schedule);
    datas.at(-1)!.resolve(data);
    await vi.advanceTimersByTimeAsync(0);
  };
  return { schedules, datas, calls, states, document, stop, answer };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("flux de la gamification", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("retour sur l'onglet pendant la première lecture : une seule lecture, rien de prêt sans elle", async () => {
    const f = start();
    f.document.hide();
    await wait(1_000);
    f.document.show();
    await wait(0);
    expect(f.calls).toHaveLength(1);
    expect(f.states).toEqual([]);
    await f.answer("v1", "d1");
    expect(f.states).toEqual([{ schedule: "v1", data: "d1", ready: true }]);
    f.stop();
  });

  it("jamais deux lectures à moins de 60 s, mesurées de début à début", async () => {
    const f = start();
    await f.answer("v1", "d1");
    f.document.hide();
    f.document.show();
    await wait(59_999);
    f.document.show();
    expect(f.calls).toEqual([0]);
    await wait(1);
    expect(f.calls).toEqual([0, 60_000]);
    f.stop();
  });

  it("une lecture lente ne repousse pas la suivante à 120 s", async () => {
    const f = start();
    await wait(45_000);
    await f.answer("v1", "d1");
    await wait(15_000);
    expect(f.calls).toEqual([0, 60_000]);
    // Plus longue que l'intervalle : pas de chevauchement, la suivante part dès sa fin.
    await wait(75_000);
    expect(f.calls).toEqual([0, 60_000]);
    await f.answer("v1", "d1");
    expect(f.calls).toEqual([0, 60_000, 135_000]);
    f.stop();
  });

  it("planning relu à chaque lecture ; un échec garde les dernières données", async () => {
    const f = start();
    await f.answer("v1", "d1");
    await wait(60_000);
    await f.answer("v2", "d2");
    expect(f.schedules).toHaveLength(2);
    expect(f.states.at(-1)).toEqual({ schedule: "v2", data: "d2", ready: true });
    await wait(60_000);
    f.schedules.at(-1)!.reject(new Error("réseau"));
    f.datas.at(-1)!.resolve(null);
    await wait(0);
    expect(f.states.at(-1)).toEqual({ schedule: "v2", data: "d2", ready: true });
    f.stop();
  });

  it("première lecture en échec : prêt sans données", async () => {
    const f = start();
    await f.answer(null, null);
    expect(f.states).toEqual([{ schedule: null, data: null, ready: true }]);
    f.stop();
  });

  it("onglet caché : aucune lecture ; relecture au retour ; plus rien après l'arrêt", async () => {
    const f = start();
    await f.answer("v1", "d1");
    f.document.hide();
    await wait(300_000);
    expect(f.calls).toHaveLength(1);
    f.document.show();
    expect(f.calls).toEqual([0, 300_000]);
    f.stop();
    await f.answer("v2", "d2");
    await wait(300_000);
    expect(f.calls).toHaveLength(2);
    expect(f.states).toHaveLength(1);
  });

  it("tournoi terminé : plus aucune lecture, ni périodique ni au retour sur l'onglet", async () => {
    const f = start();
    await f.answer("v1", "d1");
    await wait(60_000);
    await f.answer("v1", "final");
    expect(f.states.at(-1)).toEqual({ schedule: "v1", data: "final", ready: true });
    await wait(300_000);
    f.document.hide();
    f.document.show();
    await wait(300_000);
    expect(f.calls).toEqual([0, 60_000]);
    expect(f.states).toHaveLength(2);
    f.stop();
  });

  it("tournoi terminé sans planning lu : relu jusqu'à l'avoir, puis plus rien", async () => {
    const f = start();
    await f.answer(null, "final");
    expect(f.states).toEqual([{ schedule: null, data: "final", ready: true }]);
    await wait(60_000);
    expect(f.calls).toEqual([0, 60_000]);
    // Échec de la gamification : les trophées déjà lus suffisent.
    await f.answer("v1", null);
    expect(f.states.at(-1)).toEqual({ schedule: "v1", data: "final", ready: true });
    await wait(300_000);
    expect(f.calls).toEqual([0, 60_000]);
    f.stop();
  });
});

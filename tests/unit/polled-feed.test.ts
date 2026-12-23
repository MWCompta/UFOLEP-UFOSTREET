import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNAL_DEBOUNCE_MS, startPolledFeed } from "@/lib/results/polled-feed";

type S = { n: number | null; stale: boolean };

function doc() {
  const listeners = new Set<() => void>();
  return {
    hidden: false,
    addEventListener: (_: "visibilitychange", fn: () => void) => void listeners.add(fn),
    removeEventListener: (_: "visibilitychange", fn: () => void) => void listeners.delete(fn),
    show: () => listeners.forEach((fn) => fn()),
    count: () => listeners.size,
  };
}

describe("startPolledFeed", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (fetch: () => Promise<{ data: unknown; error: unknown }>, extra: Partial<Parameters<typeof startPolledFeed<S>>[0]> = {}) => {
    const d = doc();
    const states: S[] = [];
    const stop = startPolledFeed<S>({
      initial: { n: null, stale: false },
      fetch,
      read: ({ data, error }) => (error || typeof data !== "number" ? null : { n: data, stale: false }),
      onState: (s) => states.push(s),
      intervalMs: 10_000,
      document: d,
      ...extra,
    });
    return { d, states, stop };
  };

  it("une rafale de signaux ne relit qu'une fois, 1 s après le premier ; sans effet après l'arrêt", async () => {
    const fetch = vi.fn(async () => ({ data: 1, error: null }));
    let signal = () => {};
    const unsubscribe = vi.fn();
    const { stop } = make(fetch, {
      intervalMs: 60_000,
      subscribe: (fn) => {
        signal = fn;
        return unsubscribe;
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    signal();
    await vi.advanceTimersByTimeAsync(SIGNAL_DEBOUNCE_MS - 1);
    signal(); // signal en attente : ignoré
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    signal(); // nouvelle rafale
    stop(); // le signal en attente est annulé
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("onglet masqué : pas de relecture périodique ni sur signal ; retour sur l'onglet relit", async () => {
    const fetch = vi.fn(async () => ({ data: 1, error: null }));
    let signal = () => {};
    const { d } = make(fetch, { subscribe: (fn) => ((signal = fn), () => {}) });
    await vi.advanceTimersByTimeAsync(0);
    d.hidden = true;
    await vi.advanceTimersByTimeAsync(30_000);
    signal();
    await vi.advanceTimersByTimeAsync(SIGNAL_DEBOUNCE_MS);
    expect(fetch).toHaveBeenCalledTimes(1);
    d.hidden = false;
    d.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("lecture en cours : tour périodique sauté ; seule la dernière réponse lancée compte ; échec = stale", async () => {
    const resolvers: ((v: { data: unknown; error: unknown }) => void)[] = [];
    const fetch = vi.fn(() => new Promise<{ data: unknown; error: unknown }>((r) => resolvers.push(r)));
    const { states, stop } = make(fetch);
    await vi.advanceTimersByTimeAsync(10_000); // première lecture toujours en cours : tour sauté
    expect(fetch).toHaveBeenCalledTimes(1);
    stop.refresh(); // seconde lecture lancée
    resolvers[1]({ data: 2, error: null });
    await vi.advanceTimersByTimeAsync(0);
    resolvers[0]({ data: 1, error: null }); // réponse périmée : ignorée
    await vi.advanceTimersByTimeAsync(0);
    expect(states).toEqual([{ n: 2, stale: false }]);
    await vi.advanceTimersByTimeAsync(10_000);
    resolvers[2]({ data: null, error: { message: "x" } });
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toEqual({ n: 2, stale: true });
    stop();
  });

  it("arrêt : intervalle et écouteur retirés, aucune mise à jour tardive", async () => {
    let resolve: (v: { data: unknown; error: unknown }) => void = () => {};
    const fetch = vi.fn(() => new Promise<{ data: unknown; error: unknown }>((r) => (resolve = r)));
    const { d, states, stop } = make(fetch);
    expect(d.count()).toBe(1);
    stop();
    expect(d.count()).toBe(0);
    resolve({ data: 1, error: null });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(states).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

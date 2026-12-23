import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFinalsFeed, type FinalsFeedState } from "@/lib/finals/live";

const doc = { hidden: false, addEventListener: () => {}, removeEventListener: () => {} };
const empty = { seeding: "ranking", versus: { win: 4, draw: 2, loss: 2, tieCountsAsWin: false }, groups: [], categories: [] };
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("startFinalsFeed", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("lecture au démarrage, toutes les 10 s, null accepté (tournoi non publié), illisible = stale", async () => {
    const responses: { data: unknown; error: unknown }[] = [
      { data: empty, error: null },
      { data: { categories: "?" }, error: null },
      { data: null, error: null },
    ];
    const fetch = vi.fn(async () => responses.shift() ?? { data: null, error: { message: "x" } });
    const states: FinalsFeedState[] = [];
    const stop = startFinalsFeed({ fetch, onState: (s) => states.push(s), intervalMs: 10_000, document: doc });
    await flush();
    expect(states.at(-1)).toEqual({ finals: empty, stale: false, loaded: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(states.at(-1)).toEqual({ finals: empty, stale: true, loaded: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(states.at(-1)).toEqual({ finals: null, stale: false, loaded: true });
    stop();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("un signal relit 1 s plus tard, une rafale ne relit qu'une fois", async () => {
    const fetch = vi.fn(async () => ({ data: empty, error: null }));
    let signal = () => {};
    const stop = startFinalsFeed({
      fetch,
      onState: () => {},
      intervalMs: 60_000,
      document: doc,
      subscribe: (fn) => {
        signal = fn;
        return () => {};
      },
    });
    await flush();
    signal();
    signal();
    signal();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    stop();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clockAt, type LiveState } from "@/domain/live/clock";
import { nowFromServer, serverOffsetMs } from "@/lib/live/server-clock";

describe("serverOffsetMs / nowFromServer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("horloge locale en retard de 3 min : écart +180 000 ms (milieu de l'aller-retour)", () => {
    // Le serveur lit 10:00:00.000 au milieu d'un aller-retour de 200 ms ; l'horloge locale a 3 min de retard.
    const t0 = Date.parse("2026-12-19T09:56:59.900Z");
    const offset = serverOffsetMs("2026-12-19T10:00:00.000Z", t0, t0 + 200);
    expect(Math.abs(offset - 180_000)).toBeLessThanOrEqual(100);
    expect(offset).toBe(180_000);
  });

  it("horloge en avance : écart négatif ; format Postgres (microsecondes, +00:00) accepté", () => {
    const t0 = Date.parse("2026-12-19T10:05:00.000Z");
    expect(serverOffsetMs("2026-12-19T10:00:00.050123+00:00", t0, t0 + 100)).toBe(-300_000);
  });

  it("nowFromServer : heure locale corrigée de l'écart", () => {
    vi.setSystemTime(new Date("2026-12-19T09:57:00.000Z"));
    expect(nowFromServer(180_000).toISOString()).toBe("2026-12-19T10:00:00.000Z");
    expect(nowFromServer(0).toISOString()).toBe("2026-12-19T09:57:00.000Z");
  });

  it("Review Focus 1 : clockAt alimenté par nowFromServer reste juste quand l'horloge locale est décalée", () => {
    // Créneau lancé à 10:00:00 (heure serveur) : 15 min de jeu, 17 min de créneau.
    const state: LiveState = {
      status: "running",
      slot: { dayIndex: 0, kind: "round", round: 1, breakIndex: null },
      startedAt: "2026-12-19T10:00:00.000+00:00",
      pausedAt: null,
      pausedSeconds: 0,
      playSeconds: 900,
      slotSeconds: 1020,
    };
    // Il est 10:05:00 au serveur. Horloge locale : 3 min de retard, puis 4 min d'avance.
    for (const skewMs of [-180_000, 240_000]) {
      const serverAt = Date.parse("2026-12-19T10:05:00.000Z");
      vi.setSystemTime(serverAt + skewMs);
      // Lecture : départ et réponse locaux, 200 ms d'aller-retour, serveur lu au milieu.
      const t0 = Date.now() - 100;
      const offset = serverOffsetMs(new Date(serverAt).toISOString(), t0, t0 + 200);
      const corrected = clockAt(state, nowFromServer(offset));
      expect(corrected.phase).toBe("play");
      expect(corrected.remainingSeconds).toBeCloseTo(600, 0);
      // Sans correction, le décompte serait faux de l'écart.
      const raw = clockAt(state, new Date());
      expect(Math.abs(raw.remainingSeconds - 600)).toBeGreaterThan(100);
      // Une seconde plus tard (horloge locale), le chrono corrigé a perdu une seconde.
      vi.advanceTimersByTime(1_000);
      expect(clockAt(state, nowFromServer(offset)).remainingSeconds).toBeCloseTo(599, 0);
    }
  });
});

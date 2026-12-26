import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
const handlers: Record<string, (args: Record<string, unknown>) => Reply> = {};
const tables: Record<string, Reply> = {};

const supabase = {
  rpc: vi.fn(async (name: string, args: Record<string, unknown>): Promise<Reply> => {
    const h = handlers[name];
    if (!h) throw new Error(`RPC inattendue : ${name}`);
    return h(args);
  }),
  from: vi.fn((table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => tables[table] ?? { data: null, error: null },
    };
    return chain;
  }),
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { launchSlot, pauseLive, resumeLive, stopLive, setDelay, setWorkshopClosed, setScreen } =
  await import("@/app/(tournoi)/staff/table/live-actions");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T = id(1);
const OTHER_T = id(2);
const WS_A = id(10);
const WS_B = id(11);
const WS_RUP = id(12);
const p0001 = (message: string) => ({ data: null, error: { code: "P0001", message } });
const calls = (name: string) => supabase.rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);

/** Planning publié : tour 1 de 17 min (ateliers de 15 et 12 min), rupture d'un atelier de 20 min dans un bloc de 30 min, repas. */
const snapshot = {
  timeline: [
    {
      dayIndex: 0,
      kind: "round",
      round: 1,
      breakIndex: null,
      label: "Tour 1",
      start: "2026-12-13T09:00:00+01:00",
      end: "2026-12-13T09:17:00+01:00",
    },
    {
      dayIndex: 0,
      kind: "rupture",
      round: null,
      breakIndex: 0,
      label: "Rupture",
      start: "2026-12-13T09:17:00+01:00",
      end: "2026-12-13T09:47:00+01:00",
    },
    {
      dayIndex: 0,
      kind: "meal",
      round: null,
      breakIndex: 1,
      label: "Repas",
      start: "2026-12-13T12:00:00+01:00",
      end: "2026-12-13T13:00:00+01:00",
    },
  ],
  matches: [
    { phase: "rotation", round: 1, breakIndex: null, workshopId: WS_A },
    { phase: "rotation", round: 1, breakIndex: null, workshopId: WS_B },
    { phase: "rupture", round: null, breakIndex: 0, workshopId: WS_RUP },
  ],
  workshops: [
    { id: WS_A, durationMinutes: 15 },
    { id: WS_B, durationMinutes: 12 },
    { id: WS_RUP, durationMinutes: 20 },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(handlers)) delete handlers[k];
  for (const k of Object.keys(tables)) delete tables[k];
});

describe("launchSlot", () => {
  beforeEach(() => {
    handlers.staff_schedule = () => ({ data: { version: 1, publishedAt: "x", snapshot }, error: null });
    handlers.live_launch = () => ({ data: null, error: null });
  });

  it("durées calculées depuis l'instantané publié (atelier 15 min, créneau 17 → 900/1020), jamais celles du navigateur", async () => {
    const forged = {
      tournamentId: T,
      slot: { dayIndex: 0, kind: "round", round: 1, breakIndex: null },
      playSeconds: 1,
      slotSeconds: 99999,
    } as never;
    expect(await launchSlot(forged)).toEqual({ ok: true });
    expect(calls("staff_schedule")).toEqual([{ p_tournament_id: T }]);
    expect(calls("live_launch")).toEqual([
      {
        p_tournament_id: T,
        p_day_index: 0,
        p_kind: "round",
        p_round: 1,
        p_break_index: null,
        p_play_seconds: 900,
        p_slot_seconds: 1020,
      },
    ]);
  });

  it("bloc rupture (atelier de 20 min, bloc de 30) et repas (une seule phase)", async () => {
    await launchSlot({ tournamentId: T, slot: { dayIndex: 0, kind: "break", round: null, breakIndex: 0 } });
    await launchSlot({ tournamentId: T, slot: { dayIndex: 0, kind: "break", round: null, breakIndex: 1 } });
    expect(calls("live_launch").map((a) => [a.p_play_seconds, a.p_slot_seconds])).toEqual([
      [1200, 1800],
      [3600, 3600],
    ]);
  });

  it("créneau inconnu ou incohérent → LIVE_INVALID_SLOT sans lancement", async () => {
    const unknown = await launchSlot({
      tournamentId: T,
      slot: { dayIndex: 0, kind: "round", round: 9, breakIndex: null },
    });
    expect(unknown).toMatchObject({ ok: false, code: "LIVE_INVALID_SLOT" });
    expect((unknown as { message: string }).message).toMatch(/6 h/);
    expect(
      await launchSlot({ tournamentId: T, slot: { dayIndex: 1, kind: "round", round: 1, breakIndex: null } }),
    ).toMatchObject({ code: "LIVE_INVALID_SLOT" });
    // Tour sans numéro, bloc avec un numéro de tour, tournoi invalide : refusés avant toute lecture.
    expect(
      await launchSlot({ tournamentId: T, slot: { dayIndex: 0, kind: "round", round: null, breakIndex: null } }),
    ).toMatchObject({ code: "LIVE_INVALID_SLOT" });
    expect(
      await launchSlot({ tournamentId: T, slot: { dayIndex: 0, kind: "break", round: 1, breakIndex: 0 } }),
    ).toMatchObject({ code: "LIVE_INVALID_SLOT" });
    expect(
      await launchSlot({ tournamentId: "x", slot: { dayIndex: 0, kind: "round", round: 1, breakIndex: null } }),
    ).toMatchObject({ code: "LIVE_INVALID_SLOT" });
    expect(calls("staff_schedule")).toHaveLength(2);
    expect(calls("live_launch")).toEqual([]);
  });

  it("planning non publié → RESULTS_CLOSED ; refus de la base traduits", async () => {
    const slot = { dayIndex: 0, kind: "round" as const, round: 1, breakIndex: null };
    handlers.staff_schedule = () => ({ data: null, error: null });
    expect(await launchSlot({ tournamentId: T, slot })).toMatchObject({ ok: false, code: "RESULTS_CLOSED" });
    handlers.staff_schedule = () => p0001("FORBIDDEN");
    expect(await launchSlot({ tournamentId: T, slot })).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(calls("live_launch")).toEqual([]);
    handlers.staff_schedule = () => ({ data: { version: 1, publishedAt: "x", snapshot }, error: null });
    handlers.live_launch = () => p0001("LIVE_INVALID_SLOT");
    expect(await launchSlot({ tournamentId: T, slot })).toMatchObject({ ok: false, code: "LIVE_INVALID_SLOT" });
    handlers.live_launch = () => ({ data: null, error: { code: "42501", message: "permission denied" } });
    expect(await launchSlot({ tournamentId: T, slot })).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});

describe("pauseLive, resumeLive, stopLive", () => {
  it("appellent la RPC du tournoi ; refus traduits ; identifiant invalide sans appel", async () => {
    handlers.live_pause = () => ({ data: null, error: null });
    handlers.live_resume = () => p0001("LIVE_NOT_PAUSED");
    handlers.live_stop = () => p0001("LIVE_NOT_RUNNING");
    expect(await pauseLive(T)).toEqual({ ok: true });
    expect(calls("live_pause")).toEqual([{ p_tournament_id: T }]);
    const resumed = await resumeLive(T);
    expect(resumed).toMatchObject({ ok: false, code: "LIVE_NOT_PAUSED" });
    expect((resumed as { message: string }).message).toContain("pause");
    expect(await stopLive(T)).toMatchObject({ ok: false, code: "LIVE_NOT_RUNNING" });
    vi.clearAllMocks();
    expect(await pauseLive("x")).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(await resumeLive("x")).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(await stopLive("x")).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

describe("setDelay", () => {
  const from = "2026-12-13T09:17:00+01:00";
  beforeEach(() => {
    handlers.live_set_delay = () => ({ data: null, error: null });
  });

  it("minutes entières converties en secondes", async () => {
    expect(await setDelay({ tournamentId: T, dayIndex: 0, minutes: -5, fromStart: from })).toEqual({ ok: true });
    expect(await setDelay({ tournamentId: T, dayIndex: 0, minutes: 360, fromStart: from })).toEqual({ ok: true });
    expect(calls("live_set_delay")).toEqual([
      { p_tournament_id: T, p_day_index: 0, p_seconds: -300, p_from_start: from },
      { p_tournament_id: T, p_day_index: 0, p_seconds: 21600, p_from_start: from },
    ]);
  });

  it("400 min, minutes non entières, date illisible → DELAY_INVALID sans appel ; refus traduit", async () => {
    expect(await setDelay({ tournamentId: T, dayIndex: 0, minutes: 400, fromStart: from })).toMatchObject({
      ok: false,
      code: "DELAY_INVALID",
    });
    expect(await setDelay({ tournamentId: T, dayIndex: 0, minutes: -361, fromStart: from })).toMatchObject({
      code: "DELAY_INVALID",
    });
    expect(await setDelay({ tournamentId: T, dayIndex: 0, minutes: 2.5, fromStart: from })).toMatchObject({
      code: "DELAY_INVALID",
    });
    expect(await setDelay({ tournamentId: T, dayIndex: 0, minutes: 5, fromStart: "hier" })).toMatchObject({
      code: "DELAY_INVALID",
    });
    expect(supabase.rpc).not.toHaveBeenCalled();
    handlers.live_set_delay = () => p0001("RESULTS_CLOSED");
    expect(await setDelay({ tournamentId: T, dayIndex: 0, minutes: 5, fromStart: from })).toMatchObject({
      code: "RESULTS_CLOSED",
    });
  });
});

describe("setWorkshopClosed", () => {
  beforeEach(() => {
    handlers.set_workshop_closed = () => ({ data: null, error: null });
    tables.workshops = { data: { tournament_id: T }, error: null };
  });

  it("ferme avec le motif (espaces retirés), rouvre sans motif", async () => {
    expect(
      await setWorkshopClosed({
        tournamentId: T,
        workshopId: WS_A,
        closed: true,
        reason: "  Pluie, terrain glissant ",
      }),
    ).toEqual({ ok: true });
    expect(await setWorkshopClosed({ tournamentId: T, workshopId: WS_A, closed: false, reason: "ignoré" })).toEqual({
      ok: true,
    });
    expect(calls("set_workshop_closed")).toEqual([
      { p_workshop_id: WS_A, p_closed: true, p_reason: "Pluie, terrain glissant" },
      { p_workshop_id: WS_A, p_closed: false, p_reason: null },
    ]);
  });

  it("atelier d'un autre tournoi ou introuvable → FORBIDDEN sans appel", async () => {
    tables.workshops = { data: { tournament_id: OTHER_T }, error: null };
    expect(await setWorkshopClosed({ tournamentId: T, workshopId: WS_A, closed: true, reason: "Pluie" })).toMatchObject(
      { ok: false, code: "FORBIDDEN" },
    );
    tables.workshops = { data: null, error: null };
    expect(await setWorkshopClosed({ tournamentId: T, workshopId: WS_A, closed: false })).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(await setWorkshopClosed({ tournamentId: T, workshopId: "x", closed: false })).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("fermeture sans motif → CLOSE_REASON_REQUIRED, motif trop long → INVALID_REASON, sans appel", async () => {
    const none = await setWorkshopClosed({ tournamentId: T, workshopId: WS_A, closed: true, reason: "   " });
    expect(none).toMatchObject({ ok: false, code: "CLOSE_REASON_REQUIRED" });
    expect((none as { message: string }).message).toContain("motif");
    expect(await setWorkshopClosed({ tournamentId: T, workshopId: WS_A, closed: true })).toMatchObject({
      code: "CLOSE_REASON_REQUIRED",
    });
    expect(
      await setWorkshopClosed({ tournamentId: T, workshopId: WS_A, closed: true, reason: "x".repeat(501) }),
    ).toMatchObject({ code: "INVALID_REASON" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("refus de la base traduit", async () => {
    handlers.set_workshop_closed = () => p0001("RESULTS_CLOSED");
    expect(await setWorkshopClosed({ tournamentId: T, workshopId: WS_A, closed: true, reason: "Pluie" })).toMatchObject(
      { ok: false, code: "RESULTS_CLOSED" },
    );
  });
});

describe("setScreen", () => {
  beforeEach(() => {
    handlers.set_screen = () => ({ data: null, error: null });
  });

  it("annonce (espaces retirés), podium et défilement : texte seulement pour l'annonce", async () => {
    expect(
      await setScreen({ tournamentId: T, mode: "announcement", announcement: "  Remise des prix à 17 h " }),
    ).toEqual({ ok: true });
    expect(await setScreen({ tournamentId: T, mode: "podium", announcement: "ignoré" })).toEqual({ ok: true });
    expect(await setScreen({ tournamentId: T, mode: "rotation" })).toEqual({ ok: true });
    expect(calls("set_screen")).toEqual([
      { p_tournament_id: T, p_mode: "announcement", p_announcement: "Remise des prix à 17 h" },
      { p_tournament_id: T, p_mode: "podium", p_announcement: null },
      { p_tournament_id: T, p_mode: "rotation", p_announcement: null },
    ]);
  });

  it("annonce de 281 caractères ou vide, mode inconnu → SCREEN_INVALID sans appel ; 280 caractères acceptés", async () => {
    expect(await setScreen({ tournamentId: T, mode: "announcement", announcement: "a".repeat(281) })).toMatchObject({
      ok: false,
      code: "SCREEN_INVALID",
    });
    expect(await setScreen({ tournamentId: T, mode: "announcement", announcement: "  " })).toMatchObject({
      code: "SCREEN_INVALID",
    });
    expect(await setScreen({ tournamentId: T, mode: "blink" } as never)).toMatchObject({ code: "SCREEN_INVALID" });
    expect(supabase.rpc).not.toHaveBeenCalled();
    // 280 caractères (dont des emoji : comptés comme la base, un par caractère).
    expect(await setScreen({ tournamentId: T, mode: "announcement", announcement: "🏆".repeat(280) })).toEqual({
      ok: true,
    });
  });

  it("refus de la base traduit", async () => {
    handlers.set_screen = () => p0001("FORBIDDEN");
    expect(await setScreen({ tournamentId: T, mode: "podium" })).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});

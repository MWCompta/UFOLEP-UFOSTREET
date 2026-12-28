import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Client Supabase simulé : la lecture de platform_settings réussit, échoue ou lève.
const result = vi.fn<() => Promise<{ data: unknown; error: unknown }>>();
const retry = vi.fn();
const abortSignal = vi.fn();
const from = vi.fn((table: string) => {
  void table;
  const query = {
    retry: (enabled: boolean) => (retry(enabled), query),
    abortSignal: (signal: AbortSignal) => (abortSignal(signal), result()),
  };
  return { select: () => ({ limit: () => query }) };
});
vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({ from })) }));

const { GET, dynamic } = await import("@/app/api/sante/route");

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "cle-anonyme-de-test");
  from.mockClear();
  result.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

async function call() {
  const res = await GET();
  return { status: res.status, body: await res.text(), cache: res.headers.get("cache-control") };
}

describe("GET /api/sante", () => {
  it("200 {ok:true} si la lecture de platform_settings réussit", async () => {
    result.mockResolvedValue({ data: [{ public_refresh_seconds: 10 }], error: null });
    const r = await call();
    expect(from).toHaveBeenCalledWith("platform_settings");
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ ok: true });
    // Un seul essai, borné dans le temps.
    expect(retry).toHaveBeenCalledWith(false);
    expect(abortSignal.mock.calls[0][0]).toBeInstanceOf(AbortSignal);
  });

  it("503 {ok:false} sans détail si la lecture renvoie une erreur", async () => {
    result.mockResolvedValue({
      data: null,
      error: { message: "relation secrète introuvable", code: "42P01", details: "détail interne" },
    });
    const r = await call();
    expect(r.status).toBe(503);
    expect(JSON.parse(r.body)).toEqual({ ok: false });
    expect(r.body).not.toMatch(/secrète|42P01|détail/);
  });

  it("503 {ok:false} sans détail si la lecture lève (réseau, délai)", async () => {
    result.mockRejectedValue(new Error("connexion refusée à 10.0.0.1"));
    const r = await call();
    expect(r.status).toBe(503);
    expect(r.body).toBe(JSON.stringify({ ok: false }));
  });

  it("503 si la configuration manque", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    const r = await call();
    expect(r.status).toBe(503);
    expect(JSON.parse(r.body)).toEqual({ ok: false });
    expect(from).not.toHaveBeenCalled();
  });

  it("jamais mise en cache", async () => {
    result.mockResolvedValue({ data: [], error: null });
    expect(dynamic).toBe("force-dynamic");
    expect((await call()).cache).toBe("no-store");
  });
});

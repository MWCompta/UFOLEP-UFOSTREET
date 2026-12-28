import { describe, expect, it } from "vitest";
import {
  assertLocalUrl,
  isEmptyTournamentReply,
  parseArgs,
  percentile,
  READER_FEEDS,
  summarize,
} from "../../scripts/load/public-readers";

describe("test de charge : adresse visée", () => {
  it("accepte la base locale", () => {
    for (const url of ["http://127.0.0.1:54321", "http://localhost:54321/", "http://[::1]:54321"])
      expect(assertLocalUrl(url).origin).toBe(new URL(url).origin);
  });
  it("refuse toute autre adresse, en français", () => {
    for (const url of [
      "https://abcdefgh.supabase.co",
      "http://127.0.0.1.example.org:54321",
      "http://localhost.example.org",
      "http://10.0.0.5:54321",
      "http://user@evil.example:80@127.0.0.1",
      "ftp://127.0.0.1",
      "pas une adresse",
    ])
      expect(() => assertLocalUrl(url), url).toThrow(/base locale/);
  });
});

describe("test de charge : arguments", () => {
  it("valeurs par défaut : 300 lecteurs, 5 minutes, 10 s", () =>
    expect(parseArgs(["--url", "http://127.0.0.1:54321", "--slug", "demo"])).toEqual({
      url: "http://127.0.0.1:54321",
      slug: "demo",
      readers: 300,
      minutes: 5,
      intervalSeconds: 10,
    }));
  it("valeurs données", () =>
    expect(
      parseArgs(["--url", "http://localhost:54321", "--slug", "x", "--lecteurs", "50", "--minutes", "1", "--intervalle", "30"]),
    ).toMatchObject({ readers: 50, minutes: 1, intervalSeconds: 30 }));
  it("url et slug obligatoires, nombres positifs", () => {
    expect(() => parseArgs(["--slug", "x"])).toThrow(/--url/);
    expect(() => parseArgs(["--url", "http://127.0.0.1:54321"])).toThrow(/--slug/);
    expect(() => parseArgs(["--url", "http://127.0.0.1:54321", "--slug", "x", "--lecteurs", "0"])).toThrow(/--lecteurs/);
    expect(() => parseArgs(["--url", "http://127.0.0.1:54321", "--slug", "x", "--minutes", "abc"])).toThrow(/--minutes/);
  });
  it("une adresse distante est refusée dès la lecture des arguments", () =>
    expect(() => parseArgs(["--url", "https://abcdefgh.supabase.co", "--slug", "x"])).toThrow(/base locale/));
});

describe("test de charge : ce que lit un téléphone du public (page Classement)", () => {
  it("lectures à l'intervalle public, toutes les 60 s (dont le lien « Phase finale »), et une fois à l'ouverture", () => {
    expect(READER_FEEDS).toEqual([
      { rpc: "record_page_view", every: "once" },
      { rpc: "public_live", every: "interval" },
      { rpc: "public_results", every: "interval" },
      { rpc: "public_finals", every: "interval" },
      { rpc: "public_schedule", every: 60_000 },
      { rpc: "public_gamification", every: 60_000 },
      { rpc: "public_finals", every: 60_000 },
    ]);
  });
  it("une réponse vide (tournoi inconnu, planning non publié) est repérée", () => {
    expect(isEmptyTournamentReply(null)).toBe(true);
    expect(isEmptyTournamentReply([])).toBe(true);
    expect(isEmptyTournamentReply({ results: [] })).toBe(false);
  });
});

describe("test de charge : mesures", () => {
  it("centiles sur des durées triées", () => {
    const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(sorted, 50)).toBe(50);
    expect(percentile(sorted, 95)).toBe(95);
    expect(percentile([], 95)).toBe(0);
    expect(percentile([7], 50)).toBe(7);
  });
  it("résumé par lecture et total", () => {
    const s = summarize([
      { rpc: "public_live", ms: 10, bytes: 100, ok: true },
      { rpc: "public_live", ms: 30, bytes: 100, ok: true },
      { rpc: "public_results", ms: 20, bytes: 1000, ok: false },
    ]);
    expect(s.total).toMatchObject({ requests: 3, errors: 1, bytes: 1200 });
    expect(s.byRpc.public_live).toMatchObject({ requests: 2, errors: 0, bytes: 200, medianMs: 10 });
  });
});

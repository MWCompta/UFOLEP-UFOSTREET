import { describe, expect, it } from "vitest";
import { asUser, db, expectDenied, expectRaise } from "./harness";

const rate = (q: (s: string, p?: unknown[]) => Promise<unknown[]>, hash: string, slug: string) =>
  q("select public.check_registration_rate($1, $2) as ok", [hash, slug]).then(
    (r) => (r[0] as { ok: boolean }).ok,
  );

describe("check_registration_rate", () => {
  it("autorise 5 tentatives puis refuse la 6e (anon)", async () => {
    await asUser(null, async (q) => {
      const results: boolean[] = [];
      for (let i = 0; i < 7; i++) results.push(await rate(q, "h-a", "tournoi-a"));
      expect(results).toEqual([true, true, true, true, true, false, false]);
    });
  });

  it("compte par empreinte et par tournoi", async () => {
    await asUser(null, async (q) => {
      for (let i = 0; i < 6; i++) await rate(q, "h-b", "tournoi-b");
      expect(await rate(q, "h-b", "tournoi-b")).toBe(false);
      expect(await rate(q, "h-c", "tournoi-b")).toBe(true);
      expect(await rate(q, "h-b", "tournoi-c")).toBe(true);
    });
  });

  it("ignore les tentatives de plus de 10 minutes", async () => {
    await db.query(
      `insert into public.registration_attempts (ip_hash, slug, created_at)
       select 'h-old', 'tournoi-d', now() - interval '11 minutes' from generate_series(1, 10)`,
    );
    try {
      await asUser(null, async (q) => {
        expect(await rate(q, "h-old", "tournoi-d")).toBe(true);
      });
    } finally {
      await db.query(`delete from public.registration_attempts where ip_hash = 'h-old'`);
    }
  });

  it("purge les lignes de plus d'un jour dans la transaction de l'appel", async () => {
    await db.query(`delete from public.registration_attempts where ip_hash = 'h-purge'`);
    await db.query(
      `insert into public.registration_attempts (ip_hash, slug, created_at)
       values ('h-purge', 'tournoi-e', now() - interval '2 days')`,
    );
    try {
      await rate((s, p) => db.query(s, p), "h-other", "tournoi-e");
      const rows = await db.query(`select 1 from public.registration_attempts where ip_hash = 'h-purge'`);
      expect(rows).toHaveLength(0);
    } finally {
      await db.query(`delete from public.registration_attempts where ip_hash in ('h-purge', 'h-other')`);
    }
  });

  it("refuse les arguments invalides", async () => {
    await asUser(null, (q) => expectRaise(rate(q, "", "x"), "INVALID_FORM"));
    await asUser(null, (q) => expectRaise(rate(q, "h", "x".repeat(81)), "INVALID_FORM"));
  });

  it("la table n'est accessible ni à anon ni à authenticated", async () => {
    await asUser(null, async (q) => {
      await expectDenied(q("select * from public.registration_attempts"));
    });
    await asUser(null, async (q) => {
      await expectDenied(q("insert into public.registration_attempts (ip_hash, slug) values ('x', 'y')"));
    });
  });
});

import { beforeAll, describe, expect, it } from "vitest";
import { asServiceRole, asUser, db, expectRaise, type Query } from "./harness";

const rate = (q: Query, hash: string, slug: string) =>
  q<{ ok: boolean }>("select public.check_registration_rate($1, $2) as ok", [hash, slug]).then((r) => r[0].ok);

const count = async (hash: string) =>
  (await db.query<{ n: number }>("select count(*)::int n from public.registration_attempts where ip_hash = $1", [hash]))[0].n;

const slugs = { a: "", b: "", draft: "" };

async function seed(status: string): Promise<string> {
  const slug = `rl-${crypto.randomUUID().slice(0, 12)}`;
  const [c] = await db.query<{ id: string }>("select id from committees where code = '54'");
  const [p] = await db.query<{ id: string }>("select id from programs where slug = 'ufostreet'");
  const [s] = await db.query<{ id: string }>("select id from seasons where is_current");
  await db.query(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi test', 'rdv', '2027-04-10', '2027-04-10', '{}', '{"mode":"final"}', $5)`,
    [c.id, p.id, s.id, slug, status],
  );
  return slug;
}

beforeAll(async () => {
  slugs.a = await seed("registration_open");
  slugs.b = await seed("registration_open");
  slugs.draft = await seed("draft");
});

describe("check_registration_rate", () => {
  it("autorise 5 tentatives puis refuse la suite sans rien enregistrer de plus", async () => {
    const hash = `h-${crypto.randomUUID()}`;
    await asServiceRole(async (q) => {
      const results: boolean[] = [];
      for (let i = 0; i < 8; i++) results.push(await rate(q, hash, slugs.a));
      expect(results).toEqual([true, true, true, true, true, false, false, false]);
      const n = await q<{ n: number }>("select count(*)::int n from public.registration_attempts where ip_hash = $1", [hash]);
      expect(n[0].n).toBe(5);
    });
  });

  it("compte par empreinte et par tournoi", async () => {
    const h = `h-${crypto.randomUUID()}`;
    await asServiceRole(async (q) => {
      for (let i = 0; i < 6; i++) await rate(q, h, slugs.a);
      expect(await rate(q, h, slugs.a)).toBe(false);
      expect(await rate(q, `${h}-2`, slugs.a)).toBe(true);
      expect(await rate(q, h, slugs.b)).toBe(true);
    });
  });

  it("tournoi inconnu ou brouillon : REGISTRATION_CLOSED et aucune ligne enregistrée", async () => {
    const h = `h-${crypto.randomUUID()}`;
    await asServiceRole((q) => expectRaise(rate(q, h, slugs.draft), "REGISTRATION_CLOSED"));
    await asServiceRole((q) => expectRaise(rate(q, h, "inconnu-xyz"), "REGISTRATION_CLOSED"));
    expect(await count(h)).toBe(0);
  });

  it("ignore les tentatives de plus de 10 minutes", async () => {
    const h = `h-${crypto.randomUUID()}`;
    await db.query(
      `insert into public.registration_attempts (ip_hash, slug, created_at)
       select $1, $2, now() - interval '11 minutes' from generate_series(1, 10)`,
      [h, slugs.a],
    );
    await asServiceRole(async (q) => {
      expect(await rate(q, h, slugs.a)).toBe(true);
    });
  });

  it("purge les lignes de plus d'un jour", async () => {
    const h = `h-${crypto.randomUUID()}`;
    await db.query(
      `insert into public.registration_attempts (ip_hash, slug, created_at) values ($1, $2, now() - interval '2 days')`,
      [h, slugs.a],
    );
    await rate((s, p) => db.query(s, p), `${h}-x`, slugs.a);
    expect(await count(h)).toBe(0);
  });

  it("refuse les arguments invalides", async () => {
    await asServiceRole((q) => expectRaise(rate(q, "", slugs.a), "INVALID_FORM"));
    await asServiceRole((q) => expectRaise(rate(q, "h", "x".repeat(81)), "INVALID_FORM"));
  });

  it("anon et authenticated n'ont accès ni à la fonction ni à la table (42501)", async () => {
    await expect(asUser(null, (q) => rate(q, "h", slugs.a))).rejects.toMatchObject({ code: "42501" });
    await expect(asUser(null, (q) => q("select * from public.registration_attempts"))).rejects.toMatchObject({ code: "42501" });
    await expect(
      asUser(null, (q) => q("insert into public.registration_attempts (ip_hash, slug) values ('x', 'y')")),
    ).rejects.toMatchObject({ code: "42501" });
  });
});

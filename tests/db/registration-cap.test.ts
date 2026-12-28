import { beforeAll, describe, expect, it } from "vitest";
import { asServiceRole, db, expectRaise, type Query } from "./harness";

// Plafond d'inscriptions par tournoi : 60 sur une heure glissante, toutes adresses confondues,
// en plus de la limite par adresse (5 sur 10 minutes).

const CAP = 60;

const rate = (q: Query, hash: string, slug: string) =>
  q<{ ok: boolean }>("select public.check_registration_rate($1, $2) as ok", [hash, slug]).then((r) => r[0].ok);

// asServiceRole annule sa transaction : compter dans la même transaction.
const countSlug = async (q: Query, slug: string) =>
  (await q<{ n: number }>("select count(*)::int n from public.registration_attempts where slug = $1", [slug]))[0].n;

async function seed(): Promise<string> {
  const slug = `cap-${crypto.randomUUID().slice(0, 12)}`;
  const [c] = await db.query<{ id: string }>("select id from committees where code = '54'");
  const [p] = await db.query<{ id: string }>("select id from programs where slug = 'ufostreet'");
  const [s] = await db.query<{ id: string }>("select id from seasons where is_current");
  await db.query(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi plafond', 'rdv', '2027-04-10', '2027-04-10', '{}', '{"mode":"final"}', 'registration_open')`,
    [c.id, p.id, s.id, slug],
  );
  return slug;
}

/** Tentatives passées d'adresses toutes différentes. */
async function fill(slug: string, n: number, ago = "1 minute") {
  await db.query(
    `insert into public.registration_attempts (ip_hash, slug, created_at)
     select 'fill-' || gen_random_uuid(), $1, now() - $2::interval from generate_series(1, $3)`,
    [slug, ago, n],
  );
}

let shared = "";
beforeAll(async () => {
  shared = await seed();
});

describe("plafond d'inscriptions par tournoi", () => {
  it(`accepte ${CAP} inscriptions d'adresses différentes en une heure, refuse la suivante avec REGISTRATION_BURST`, async () => {
    const slug = await seed();
    await asServiceRole(async (q) => {
      for (let i = 0; i < CAP; i++) expect(await rate(q, `a-${i}-${crypto.randomUUID()}`, slug)).toBe(true);
      await q("savepoint s");
      await expectRaise(rate(q, `a-new-${crypto.randomUUID()}`, slug), "REGISTRATION_BURST");
      await q("rollback to savepoint s");
      // Rien n'est enregistré au-delà du plafond.
      expect(await countSlug(q, slug)).toBe(CAP);
    });
  });

  it("une fenêtre glissante d'une heure : les tentatives plus anciennes ne comptent pas", async () => {
    const slug = await seed();
    await fill(slug, CAP, "61 minutes");
    await fill(slug, CAP - 1, "59 minutes");
    await asServiceRole(async (q) => {
      expect(await rate(q, `b-${crypto.randomUUID()}`, slug)).toBe(true);
      await expectRaise(rate(q, `b-${crypto.randomUUID()}`, slug), "REGISTRATION_BURST");
    });
  });

  it("le plafond d'un tournoi ne touche pas les autres tournois", async () => {
    const full = await seed();
    await fill(full, CAP);
    await asServiceRole(async (q) => {
      expect(await rate(q, `c-${crypto.randomUUID()}`, shared)).toBe(true);
    });
    await asServiceRole((q) => expectRaise(rate(q, `c-${crypto.randomUUID()}`, full), "REGISTRATION_BURST"));
  });

  it("la limite par adresse (5 sur 10 minutes) est inchangée", async () => {
    const slug = await seed();
    const hash = `d-${crypto.randomUUID()}`;
    await asServiceRole(async (q) => {
      const results: boolean[] = [];
      for (let i = 0; i < 7; i++) results.push(await rate(q, hash, slug));
      expect(results).toEqual([true, true, true, true, true, false, false]);
      expect(await countSlug(q, slug)).toBe(5);
    });
  });
});

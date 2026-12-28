import { describe, expect, it } from "vitest";
import { asServiceRole, db, type Query } from "./harness";

const rate = (q: Query, email: string, ip: string) =>
  q<{ ok: boolean }>("select public.check_auth_mail_rate($1, $2) as ok", [email, ip]).then((r) => r[0].ok);

const id = () => crypto.randomUUID();

describe("check_auth_mail_rate", () => {
  it("par adresse : 3 envois par heure, quelle que soit la provenance, sans enregistrer les refus", async () => {
    const email = `e-${id()}`;
    await asServiceRole(async (q) => {
      const results: boolean[] = [];
      for (let i = 0; i < 5; i++) results.push(await rate(q, email, `ip-${id()}`));
      expect(results).toEqual([true, true, true, false, false]);
      const [{ n }] = await q<{ n: number }>(
        "select count(*)::int n from public.auth_mail_attempts where email_hash = $1",
        [email],
      );
      expect(n).toBe(3);
    });
  });

  it("par provenance : 10 envois par heure, quelles que soient les adresses", async () => {
    const ip = `ip-${id()}`;
    await asServiceRole(async (q) => {
      const results: boolean[] = [];
      for (let i = 0; i < 12; i++) results.push(await rate(q, `e-${id()}`, ip));
      expect(results).toEqual([...Array(10).fill(true), false, false]);
      expect(await rate(q, `e-${id()}`, `ip-${id()}`)).toBe(true);
    });
  });

  it("reste exact quand les demandes arrivent en même temps (même provenance, même adresse)", async () => {
    const call = async (email: string, ip: string) =>
      (await db.query<{ ok: boolean }>("select public.check_auth_mail_rate($1, $2) as ok", [email, ip]))[0].ok;
    const ip = `ip-${id()}`;
    const byIp = await Promise.all(Array.from({ length: 25 }, () => call(`e-${id()}`, ip)));
    expect(byIp.filter(Boolean)).toHaveLength(10);
    const email = `e-${id()}`;
    const byEmail = await Promise.all(Array.from({ length: 12 }, () => call(email, `ip-${id()}`)));
    expect(byEmail.filter(Boolean)).toHaveLength(3);
  });

  it("oublie les envois de plus d'une heure et purge ceux de plus d'un jour", async () => {
    const email = `e-${id()}`;
    await db.query(
      `insert into public.auth_mail_attempts (email_hash, ip_hash, created_at)
       select $1, $2, now() - interval '61 minutes' from generate_series(1, 10)`,
      [email, `ip-${id()}`],
    );
    await db.query(
      `insert into public.auth_mail_attempts (email_hash, ip_hash, created_at)
       values ('vieux', $1, now() - interval '2 days')`,
      [`ip-${id()}`],
    );
    await asServiceRole(async (q) => {
      expect(await rate(q, email, `ip-${id()}`)).toBe(true);
      const old = await q("select 1 from public.auth_mail_attempts where created_at < now() - interval '1 day'");
      expect(old).toHaveLength(0);
    });
  });
});

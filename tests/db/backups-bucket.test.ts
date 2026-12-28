import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, db, type Query } from "./harness";

// Bucket privé « backups » (20270102002900) : seules la clé de service et le tableau de bord
// Supabase y accèdent. Le schéma storage est fourni par Supabase, ou par
// supabase/test-support/storage-stub.sql sur PostgreSQL nu (mêmes droits, RLS active).

const NAME = `test-${crypto.randomUUID()}.dump`;
let member: string;
let architect: string;

beforeAll(async () => {
  member = await createUser();
  architect = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  await db.query("insert into storage.objects (bucket_id, name) values ('backups', $1)", [NAME]);
});

afterAll(async () => {
  await db.query("delete from storage.objects where bucket_id = 'backups' and name like 'test-%'");
});

async function count(q: Query): Promise<number> {
  const r = await q<{ n: string }>("select count(*) n from storage.objects where bucket_id = 'backups'");
  return Number(r[0].n);
}

/** Exige un refus RLS (42501) pour l'écriture. */
async function expectRlsDenied(p: Promise<unknown>): Promise<void> {
  await expect(p).rejects.toMatchObject({ code: "42501" });
}

describe("bucket backups", () => {
  it("existe et n'est pas public", async () => {
    const r = await db.query<{ public: boolean }>("select public from storage.buckets where id = 'backups'");
    expect(r).toEqual([{ public: false }]);
  });

  it("aucune politique storage ne nomme le bucket backups", async () => {
    const r = await db.query(
      `select policyname from pg_policies where schemaname = 'storage'
         and (coalesce(qual, '') like '%backups%' or coalesce(with_check, '') like '%backups%')`,
    );
    expect(r).toEqual([]);
  });

  const who: [string, () => string | null][] = [
    ["anon", () => null],
    ["authenticated (compte connecté)", () => member],
    ["authenticated (architecte)", () => architect],
  ];

  for (const [label, user] of who) {
    describe(label, () => {
      it("ne voit ni le bucket ni ses fichiers", async () => {
        await asUser(user(), async (q) => {
          expect(await q("select id from storage.buckets where id = 'backups'")).toEqual([]);
          expect(await count(q)).toBe(0);
          expect(await q("select name from storage.objects where name = $1", [NAME])).toEqual([]);
        });
      });

      it("ne peut pas y déposer de fichier", async () => {
        await asUser(user(), (q) =>
          expectRlsDenied(q("insert into storage.objects (bucket_id, name) values ('backups', 'test-intrus.dump')")),
        );
      });

      it("ne peut ni modifier ni effacer un fichier existant", async () => {
        await asUser(user(), async (q) => {
          expect(await q("update storage.objects set name = 'test-renomme.dump' where bucket_id = 'backups' returning id")).toEqual([]);
          expect(await q("delete from storage.objects where bucket_id = 'backups' returning id")).toEqual([]);
        });
        const r = await db.query("select 1 from storage.objects where bucket_id = 'backups' and name = $1", [NAME]);
        expect(r).toHaveLength(1);
      });

      it("ne peut pas créer ni rendre public un bucket", async () => {
        await asUser(user(), (q) =>
          expectRlsDenied(q("insert into storage.buckets (id, name, public) values ('test-intrus', 'test-intrus', true)")),
        );
        await asUser(user(), async (q) => {
          expect(await q("update storage.buckets set public = true where id = 'backups' returning id")).toEqual([]);
        });
      });
    });
  }
});

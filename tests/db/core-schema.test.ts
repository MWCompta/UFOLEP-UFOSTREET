import { describe, expect, it } from "vitest";
import { createUser, db } from "./harness";

async function committee54(): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "select id from committees where code = '54'",
  );
  return rows[0].id;
}

async function sqlState(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
  } catch (err) {
    return (err as { code?: string }).code;
  }
  return undefined;
}

describe("schéma cœur", () => {
  it("refuse un architecte avec périmètre de comité (23514)", async () => {
    const u = await createUser();
    const c = await committee54();
    expect(
      await sqlState(
        db.query(
          "insert into role_assignments (user_id, role, committee_id) values ($1, 'architect', $2)",
          [u, c],
        ),
      ),
    ).toBe("23514");
  });

  it("refuse un tournament_manager sans comité (23514)", async () => {
    const u = await createUser();
    expect(
      await sqlState(
        db.query(
          "insert into role_assignments (user_id, role) values ($1, 'tournament_manager')",
          [u],
        ),
      ),
    ).toBe("23514");
  });

  it("refuse un staff sans tournoi (23514) et accepte un staff avec tournoi", async () => {
    const u = await createUser();
    expect(
      await sqlState(
        db.query(
          "insert into role_assignments (user_id, role) values ($1, 'staff')",
          [u],
        ),
      ),
    ).toBe("23514");
    await db.query(
      "insert into role_assignments (user_id, role, tournament_id) values ($1, 'staff', gen_random_uuid())",
      [u],
    );
  });

  it("refuse un doublon exact (23505)", async () => {
    const u = await createUser();
    const c = await committee54();
    const sql =
      "insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)";
    await db.query(sql, [u, c]);
    expect(await sqlState(db.query(sql, [u, c]))).toBe("23505");
  });

  it("crée un profil à la création d'un utilisateur", async () => {
    const id = await createUser({ email: "a@x.fr" });
    const rows = await db.query<{ email: string; is_anonymous: boolean }>(
      "select email, is_anonymous from profiles where id = $1",
      [id],
    );
    expect(rows).toEqual([{ email: "a@x.fr", is_anonymous: false }]);
  });

  it("crée un profil anonyme sans e-mail", async () => {
    const id = await createUser({ anonymous: true });
    const rows = await db.query<{ email: string | null; is_anonymous: boolean }>(
      "select email, is_anonymous from profiles where id = $1",
      [id],
    );
    expect(rows).toEqual([{ email: null, is_anonymous: true }]);
  });

  it("reprend prénom et nom depuis les métadonnées", async () => {
    const rows = await db.query<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data)
       values ('m@x.fr', '{"first_name":"Ada","last_name":"Lovelace"}') returning id`,
    );
    const p = await db.query<{ first_name: string; last_name: string }>(
      "select first_name, last_name from profiles where id = $1",
      [rows[0].id],
    );
    expect(p).toEqual([{ first_name: "Ada", last_name: "Lovelace" }]);
  });

  it("seed : 101 comités dont le 54", async () => {
    const n = await db.query<{ n: string }>("select count(*) n from committees");
    expect(Number(n[0].n)).toBe(101);
    const c = await db.query<{ name: string; department: string; region: string }>(
      "select name, department, region from committees where code = '54'",
    );
    expect(c).toEqual([
      {
        name: "Comité UFOLEP Meurthe-et-Moselle",
        department: "Meurthe-et-Moselle",
        region: "Grand Est",
      },
    ]);
    const codes = await db.query<{ code: string }>(
      "select code from committees where code in ('01','2A','2B','971','976') order by code",
    );
    expect(codes.map((r) => r.code)).toEqual(["01", "2A", "2B", "971", "976"]);
  });

  it("seed : dispositif ufostreet avec thème conforme", async () => {
    const rows = await db.query<{ name: string; theme: Record<string, unknown> }>(
      "select name, theme from programs where slug = 'ufostreet'",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("UFOSTREET");
    expect(Object.keys(rows[0].theme).sort()).toEqual(["colors", "fonts", "heroImages", "logoPath"]);
  });

  it("platform_settings : défaut 10 s, minimum 3 (23514)", async () => {
    const r = await db.query<{ public_refresh_seconds: number }>(
      "select public_refresh_seconds from platform_settings",
    );
    expect(r).toEqual([{ public_refresh_seconds: 10 }]);
    expect(
      await sqlState(
        db.query("update platform_settings set public_refresh_seconds = 2"),
      ),
    ).toBe("23514");
  });
});

import { describe, expect, it } from "vitest";
import { asUser, createUser, db, expectDenied } from "./harness";

describe("harness", () => {
  it("auth.uid() renvoie l'utilisateur courant", async () => {
    const id = await createUser();
    const rows = await asUser(id, (q) => q<{ id: string }>("select auth.uid() as id"));
    expect(rows[0].id).toBe(id);
  });

  it("auth.uid() est null pour anon", async () => {
    const rows = await asUser(null, (q) => q<{ id: string | null }>("select auth.uid() as id"));
    expect(rows[0].id).toBeNull();
  });

  it("le rôle courant est authenticated", async () => {
    const id = await createUser();
    const rows = await asUser(id, (q) => q<{ current_user: string }>("select current_user"));
    expect(rows[0].current_user).toBe("authenticated");
  });

  it("expectDenied accepte un refus de droits et rejette un succès", async () => {
    const id = await createUser();
    await expectDenied(asUser(id, (q) => q("create table public.x (a int)")));
    await expect(expectDenied(Promise.resolve(1))).rejects.toThrow();
  });

  it("les privilèges par défaut s'appliquent aux tables créées par postgres", async () => {
    await db.query("create table public.harness_grants (a int)");
    try {
      await db.query("insert into public.harness_grants values (1)");
      const id = await createUser();
      const auth = await asUser(id, (q) => q("select * from public.harness_grants"));
      const anon = await asUser(null, (q) => q("select * from public.harness_grants"));
      expect(auth).toHaveLength(1);
      expect(anon).toHaveLength(1);
    } finally {
      await db.query("drop table public.harness_grants");
    }
  });

  it("les claims d'un utilisateur anonyme portent is_anonymous", async () => {
    const id = await createUser({ anonymous: true });
    const rows = await asUser(id, (q) =>
      q<{ anon: string | null }>("select auth.jwt() ->> 'is_anonymous' as anon"),
    );
    expect(rows[0].anon).toBe("true");
  });
});

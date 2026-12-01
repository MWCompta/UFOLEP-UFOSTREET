import { describe, expect, it } from "vitest";
import { asUser, createUser, expectDenied } from "./harness";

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
});

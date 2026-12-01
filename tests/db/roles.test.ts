import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  asUser,
  beginAsUser,
  createUser,
  db,
  expectDenied,
  expectRaise,
  waitForLockWait,
} from "./harness";

type Fixtures = {
  architectA: string;
  architectB: string;
  manager54: string;
  committeeManager54: string;
  c54: string;
  c57: string;
};

let f: Fixtures;

const grant = "select public.grant_role($1, $2, $3, $4) id";
const revoke = "select public.revoke_role($1)";

async function committeeId(code: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "select id from committees where code = $1",
    [code],
  );
  return rows[0].id;
}

async function assignmentId(userId: string, role: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "select id from role_assignments where user_id = $1 and role = $2",
    [userId, role],
  );
  return rows[0].id;
}

async function architectIds(): Promise<string[]> {
  const rows = await db.query<{ user_id: string }>(
    "select user_id from role_assignments where role = 'architect' order by user_id",
  );
  return rows.map((r) => r.user_id);
}

beforeAll(async () => {
  // Les tests « dernier architecte » exigent que A et B soient les seuls
  // architectes : on retire ceux laissés par d'autres fichiers de test.
  await db.query("delete from role_assignments where role = 'architect'");
  const c54 = await committeeId("54");
  const c57 = await committeeId("57");
  const architectA = await createUser();
  const architectB = await createUser();
  const manager54 = await createUser();
  const committeeManager54 = await createUser();
  await db.query(
    "insert into role_assignments (user_id, role) values ($1, 'architect'), ($2, 'architect')",
    [architectA, architectB],
  );
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'committee_manager', $2)`,
    [manager54, c54, committeeManager54],
  );
  f = { architectA, architectB, manager54, committeeManager54, c54, c57 };
});

afterAll(async () => {
  await db.query("update platform_settings set committee_managers_enabled = false");
});

describe("grant_role", () => {
  it("un chargé 54 ne peut pas attribuer architect ni tournament_manager", async () => {
    const x = await createUser();
    await expectRaise(
      asUser(f.manager54, (q) => q(grant, [x, "architect", null, null])),
      "FORBIDDEN",
    );
    await expectRaise(
      asUser(f.manager54, (q) => q(grant, [x, "tournament_manager", f.c54, null])),
      "FORBIDDEN",
    );
  });

  it("anon ne peut pas appeler les RPC (42501)", async () => {
    const x = await createUser();
    await expectDenied(asUser(null, (q) => q(grant, [x, "architect", null, null])));
    await expectDenied(
      asUser(null, (q) => q(revoke, ["00000000-0000-0000-0000-000000000000"])),
    );
  });

  it("l'architecte attribue architect à B → OK, audit role.granted", async () => {
    const x = await createUser();
    const res = await asUser(f.architectA, async (q) => {
      const [{ id }] = await q<{ id: string }>(grant, [x, "architect", null, null]);
      const roles = await q<{ id: string; granted_by: string }>(
        "select id, granted_by from role_assignments where user_id = $1 and role = 'architect'",
        [x],
      );
      const audit = await q<{ actor_id: string; entity_id: string; details: { user_id: string; role: string } }>(
        "select actor_id, entity_id, details from audit_log where action = 'role.granted' and entity_id = $1",
        [id],
      );
      return { id, roles, audit };
    });
    expect(res.roles).toEqual([{ id: res.id, granted_by: f.architectA }]);
    expect(res.audit).toHaveLength(1);
    expect(res.audit[0].actor_id).toBe(f.architectA);
    expect(res.audit[0].details).toMatchObject({ user_id: x, role: "architect" });
  });

  it("attribution déjà existante → renvoie l'id existant sans doublon", async () => {
    const id = await assignmentId(f.manager54, "tournament_manager");
    const rows = await asUser(f.architectA, (q) =>
      q<{ id: string }>(grant, [f.manager54, "tournament_manager", f.c54, null]),
    );
    expect(rows[0].id).toBe(id);
  });

  it("périmètre incohérent → INVALID_SCOPE", async () => {
    const x = await createUser();
    await expectRaise(
      asUser(f.architectA, (q) => q(grant, [x, "architect", f.c54, null])),
      "INVALID_SCOPE",
    );
    await expectRaise(
      asUser(f.architectA, (q) => q(grant, [x, "tournament_manager", null, null])),
      "INVALID_SCOPE",
    );
    await expectRaise(
      asUser(f.architectA, (q) => q(grant, [x, "committee_manager", null, null])),
      "INVALID_SCOPE",
    );
  });

  it("cible anonyme ou inexistante → INVALID_TARGET", async () => {
    const anonymous = await createUser({ anonymous: true });
    await expectRaise(
      asUser(f.architectA, (q) => q(grant, [anonymous, "tournament_manager", f.c54, null])),
      "INVALID_TARGET",
    );
    const rows = await db.query<{ id: string }>("select gen_random_uuid() id");
    await expectRaise(
      asUser(f.architectA, (q) => q(grant, [rows[0].id, "tournament_manager", f.c54, null])),
      "INVALID_TARGET",
    );
  });

  it("grant_role(x, 'staff', null, tournoi) → USE_TOURNAMENT_STAFF_FLOW", async () => {
    const x = await createUser();
    await expectRaise(
      asUser(f.architectA, (q) =>
        q("select public.grant_role($1, 'staff', null, gen_random_uuid())", [x]),
      ),
      "USE_TOURNAMENT_STAFF_FLOW",
    );
  });

  it("responsable de comité (fonction activée) : tournament_manager 54 oui ; 57 et committee_manager non", async () => {
    const x = await createUser();
    await expectRaise(
      asUser(f.committeeManager54, (q) => q(grant, [x, "tournament_manager", f.c54, null])),
      "FORBIDDEN",
    );
    await db.query("update platform_settings set committee_managers_enabled = true");
    try {
      const ok = await asUser(f.committeeManager54, (q) =>
        q<{ id: string }>(grant, [x, "tournament_manager", f.c54, null]),
      );
      expect(ok).toHaveLength(1);
      await expectRaise(
        asUser(f.committeeManager54, (q) => q(grant, [x, "tournament_manager", f.c57, null])),
        "FORBIDDEN",
      );
      await expectRaise(
        asUser(f.committeeManager54, (q) => q(grant, [x, "committee_manager", f.c54, null])),
        "FORBIDDEN",
      );
      await expectRaise(
        asUser(f.committeeManager54, (q) => q(grant, [x, "architect", null, null])),
        "FORBIDDEN",
      );
    } finally {
      await db.query("update platform_settings set committee_managers_enabled = false");
    }
  });
});

describe("revoke_role", () => {
  it("l'architecte retire un rôle de chargé → audit role.revoked ; le chargé ne retire rien", async () => {
    const x = await createUser();
    await db.query(
      "insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)",
      [x, f.c54],
    );
    const id = await assignmentId(x, "tournament_manager");
    await expectRaise(asUser(f.manager54, (q) => q(revoke, [id])), "FORBIDDEN");
    const archId = await assignmentId(f.architectA, "architect");
    await expectRaise(asUser(f.manager54, (q) => q(revoke, [archId])), "FORBIDDEN");
    const res = await asUser(f.architectA, async (q) => {
      await q(revoke, [id]);
      return {
        left: await q("select 1 from role_assignments where id = $1", [id]),
        audit: await q<{ actor_id: string; details: { user_id: string; role: string } }>(
          "select actor_id, details from audit_log where action = 'role.revoked' and entity_id = $1",
          [id],
        ),
      };
    });
    expect(res.left).toHaveLength(0);
    expect(res.audit).toHaveLength(1);
    expect(res.audit[0].actor_id).toBe(f.architectA);
    expect(res.audit[0].details).toMatchObject({ user_id: x, role: "tournament_manager" });
  });

  it("attribution inconnue → FORBIDDEN", async () => {
    await expectRaise(
      asUser(f.architectA, (q) => q(revoke, ["00000000-0000-0000-0000-000000000000"])),
      "FORBIDDEN",
    );
  });

  it("deux architectes : l'un retire l'autre → OK ; le dernier retire son rôle → LAST_ARCHITECT", async () => {
    expect(await architectIds()).toEqual([f.architectA, f.architectB].sort());
    const idA = await assignmentId(f.architectA, "architect");
    const idB = await assignmentId(f.architectB, "architect");
    await asUser(f.architectA, async (q) => {
      await q(revoke, [idB]);
      expect(await q("select 1 from role_assignments where role = 'architect'")).toHaveLength(1);
      await expectRaise(q(revoke, [idA]), "LAST_ARCHITECT");
    });
  });

  it("deux retraits simultanés croisés → un seul réussit (LAST_ARCHITECT pour l'autre)", async () => {
    const idA = await assignmentId(f.architectA, "architect");
    const idB = await assignmentId(f.architectB, "architect");
    const tA = await beginAsUser(f.architectA);
    const tB = await beginAsUser(f.architectB);
    try {
      await tA.q(revoke, [idB]);
      const second = tB.q(revoke, [idA]);
      second.catch(() => undefined);
      await waitForLockWait();
      await tA.commit();
      await expectRaise(second, "LAST_ARCHITECT");
      await tB.rollback();
      expect(await architectIds()).toEqual([f.architectA]);
    } finally {
      await tA.rollback();
      await tB.rollback();
      await db.query(
        `insert into role_assignments (user_id, role) values ($1, 'architect')
         on conflict do nothing`,
        [f.architectB],
      );
    }
  });
});

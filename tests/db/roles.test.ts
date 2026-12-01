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

  it("cible non confirmée → INVALID_TARGET ; comité désactivé → COMMITTEE_NOT_FOUND", async () => {
    const unconfirmed = await createUser({ confirmed: false });
    await expectRaise(
      asUser(f.architectA, (q) => q(grant, [unconfirmed, "tournament_manager", f.c54, null])),
      "INVALID_TARGET",
    );
    const x = await createUser();
    await db.query("update committees set is_active = false where id = $1", [f.c57]);
    try {
      await expectRaise(
        asUser(f.architectA, (q) => q(grant, [x, "tournament_manager", f.c57, null])),
        "COMMITTEE_NOT_FOUND",
      );
    } finally {
      await db.query("update committees set is_active = true where id = $1", [f.c57]);
    }
  });

  it("responsable de comité (fonction activée) ne s'attribue pas tournament_manager ; l'architecte peut", async () => {
    await db.query("update platform_settings set committee_managers_enabled = true");
    try {
      await expectRaise(
        asUser(f.committeeManager54, (q) =>
          q(grant, [f.committeeManager54, "tournament_manager", f.c54, null]),
        ),
        "CANNOT_MODIFY_OWN_ROLES",
      );
    } finally {
      await db.query("update platform_settings set committee_managers_enabled = false");
    }
    await asUser(f.architectA, async (q) => {
      const [{ id }] = await q<{ id: string }>(grant, [f.architectA, "tournament_manager", f.c54, null]);
      await q(revoke, [id]);
      expect(await q("select 1 from role_assignments where id = $1", [id])).toHaveLength(0);
    });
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

  it("responsable de comité (fonction activée) : retire tournament_manager 54 ; pas 57, pas committee_manager, pas son propre rôle", async () => {
    const x54 = await createUser();
    const x57 = await createUser();
    const otherCm = await createUser();
    await db.query(
      `insert into role_assignments (user_id, role, committee_id) values
       ($1, 'tournament_manager', $4), ($2, 'tournament_manager', $5),
       ($3, 'committee_manager', $4), ($6, 'tournament_manager', $4)`,
      [x54, x57, otherCm, f.c54, f.c57, f.committeeManager54],
    );
    const id54 = await assignmentId(x54, "tournament_manager");
    const id57 = await assignmentId(x57, "tournament_manager");
    const idCm = await assignmentId(otherCm, "committee_manager");
    const idOwn = await assignmentId(f.committeeManager54, "tournament_manager");
    await db.query("update platform_settings set committee_managers_enabled = true");
    try {
      await asUser(f.committeeManager54, async (q) => {
        await q(revoke, [id54]);
        expect(await q("select 1 from role_assignments where id = $1", [id54])).toHaveLength(0);
      });
      await expectRaise(asUser(f.committeeManager54, (q) => q(revoke, [id57])), "FORBIDDEN");
      await expectRaise(asUser(f.committeeManager54, (q) => q(revoke, [idCm])), "FORBIDDEN");
      await expectRaise(
        asUser(f.committeeManager54, (q) => q(revoke, [idOwn])),
        "CANNOT_MODIFY_OWN_ROLES",
      );
    } finally {
      await db.query("update platform_settings set committee_managers_enabled = false");
      await db.query("delete from role_assignments where id = $1", [idOwn]);
    }
  });

  it("attribution staff : architecte → USE_TOURNAMENT_STAFF_FLOW ; chargé → FORBIDDEN", async () => {
    const x = await createUser();
    const [{ id }] = await db.query<{ id: string }>(
      "insert into role_assignments (user_id, role, tournament_id) values ($1, 'staff', gen_random_uuid()) returning id",
      [x],
    );
    await expectRaise(asUser(f.architectA, (q) => q(revoke, [id])), "USE_TOURNAMENT_STAFF_FLOW");
    await expectRaise(asUser(f.manager54, (q) => q(revoke, [id])), "FORBIDDEN");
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
    // un architecte retire son propre rôle tant qu'il en reste un autre
    await asUser(f.architectA, async (q) => {
      await q(revoke, [idA]);
      const [{ v }] = await q<{ v: boolean }>("select public.is_architect() v");
      expect(v).toBe(false);
    });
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

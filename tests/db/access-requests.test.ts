import { beforeAll, describe, expect, it } from "vitest";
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
  architect: string;
  architect2: string;
  manager54: string;
  committeeManager54: string;
  c54: string;
  c57: string;
};

let f: Fixtures;

async function committeeId(code: string): Promise<string> {
  const rows = await db.query<{ id: string }>(
    "select id from committees where code = $1",
    [code],
  );
  return rows[0].id;
}

/** Soumet une demande via la RPC et valide la transaction. */
async function submitCommitted(
  userId: string,
  committee: string,
  title = "Animateur·rice",
): Promise<string> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<{ id: string }>(
      "select public.submit_access_request($1, $2, $3) id",
      [committee, title, "Bonjour"],
    );
    await tx.commit();
    return rows[0].id;
  } finally {
    await tx.rollback();
  }
}

/** Décide d'une demande via la RPC et valide la transaction. */
async function decideCommitted(userId: string, requestId: string, approve: boolean): Promise<void> {
  const tx = await beginAsUser(userId);
  try {
    await tx.q("select public.decide_access_request($1, $2, $3)", [
      requestId,
      approve,
      "Note",
    ]);
    await tx.commit();
  } finally {
    await tx.rollback();
  }
}

async function request(id: string) {
  const rows = await db.query<{
    status: string;
    decided_by: string | null;
    decided_at: Date | null;
    decision_note: string | null;
  }>(
    "select status, decided_by, decided_at, decision_note from access_requests where id = $1",
    [id],
  );
  return rows[0];
}

async function roleCount(userId: string, committee: string): Promise<number> {
  const rows = await db.query<{ n: string }>(
    `select count(*) n from role_assignments
     where user_id = $1 and role = 'tournament_manager' and committee_id = $2`,
    [userId, committee],
  );
  return Number(rows[0].n);
}

const submit = "select public.submit_access_request($1, $2, $3) id";
const decide = "select public.decide_access_request($1, $2, $3)";

beforeAll(async () => {
  const c54 = await committeeId("54");
  const c57 = await committeeId("57");
  const architect = await createUser();
  const architect2 = await createUser();
  const manager54 = await createUser();
  const committeeManager54 = await createUser();
  await db.query(
    "insert into role_assignments (user_id, role) values ($1, 'architect'), ($2, 'architect')",
    [architect, architect2],
  );
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'committee_manager', $2)`,
    [manager54, c54, committeeManager54],
  );
  f = { architect, architect2, manager54, committeeManager54, c54, c57 };
});

describe("submit_access_request", () => {
  it("utilisateur non confirmé → EMAIL_NOT_CONFIRMED", async () => {
    const u = await createUser({ confirmed: false });
    await expectRaise(
      asUser(u, (q) => q(submit, [f.c54, "Animateur", null])),
      "EMAIL_NOT_CONFIRMED",
    );
  });

  it("utilisateur anonyme → EMAIL_NOT_CONFIRMED", async () => {
    const u = await createUser({ anonymous: true });
    await expectRaise(
      asUser(u, (q) => q(submit, [f.c54, "Animateur", null])),
      "EMAIL_NOT_CONFIRMED",
    );
  });

  it("anon ne peut pas appeler la RPC (42501)", async () => {
    await expectDenied(asUser(null, (q) => q(submit, [f.c54, "Animateur", null])));
  });

  it("utilisateur confirmé → id, statut pending, audit access_request.submitted", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c54);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect((await request(id)).status).toBe("pending");
    const audit = await db.query<{ actor_id: string; entity: string }>(
      "select actor_id, entity from audit_log where action = 'access_request.submitted' and entity_id = $1",
      [id],
    );
    expect(audit).toEqual([{ actor_id: u, entity: "access_request" }]);
  });

  it("deuxième soumission → REQUEST_ALREADY_PENDING (même sur un autre comité)", async () => {
    const u = await createUser();
    await submitCommitted(u, f.c54);
    await expectRaise(
      asUser(u, (q) => q(submit, [f.c54, "Animateur", null])),
      "REQUEST_ALREADY_PENDING",
    );
    await expectRaise(
      asUser(u, (q) => q(submit, [f.c57, "Animateur", null])),
      "REQUEST_ALREADY_PENDING",
    );
  });

  it("un chargé 54 qui redemande le 54 → ALREADY_GRANTED", async () => {
    await expectRaise(
      asUser(f.manager54, (q) => q(submit, [f.c54, "Animateur", null])),
      "ALREADY_GRANTED",
    );
  });

  it("fonction vide ou > 120 caractères → INVALID_FUNCTION_TITLE", async () => {
    const u = await createUser();
    for (const title of [null, "", "   ", "x".repeat(121)]) {
      await expectRaise(
        asUser(u, (q) => q(submit, [f.c54, title, null])),
        "INVALID_FUNCTION_TITLE",
      );
    }
    const ok = await asUser(u, (q) => q<{ id: string }>(submit, [f.c54, "x".repeat(120), null]));
    expect(ok).toHaveLength(1);
  });

  it("message > 2000 caractères → TEXT_TOO_LONG", async () => {
    const u = await createUser();
    await expectRaise(
      asUser(u, (q) => q(submit, [f.c54, "Animateur", "x".repeat(2001)])),
      "TEXT_TOO_LONG",
    );
  });

  it("comité inconnu → COMMITTEE_NOT_FOUND", async () => {
    const u = await createUser();
    const rows = await db.query<{ id: string }>("select gen_random_uuid() id");
    await expectRaise(
      asUser(u, (q) => q(submit, [rows[0].id, "Animateur", null])),
      "COMMITTEE_NOT_FOUND",
    );
  });
});

describe("access_requests — RLS", () => {
  it("le demandeur lit sa demande ; un autre utilisateur, un chargé 54 et anon non ; l'architecte oui", async () => {
    const u = await createUser();
    const other = await createUser();
    const id = await submitCommitted(u, f.c54);
    const sql = "select id from access_requests where id = $1";
    expect(await asUser(u, (q) => q(sql, [id]))).toHaveLength(1);
    expect(await asUser(other, (q) => q(sql, [id]))).toHaveLength(0);
    expect(await asUser(f.manager54, (q) => q(sql, [id]))).toHaveLength(0);
    expect(await asUser(null, (q) => q(sql, [id]))).toHaveLength(0);
    expect(await asUser(f.architect, (q) => q(sql, [id]))).toHaveLength(1);
  });

  it("le demandeur ne modifie pas sa demande en direct", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c54);
    await expectDenied(
      asUser(u, (q) => q("update access_requests set status = 'approved' where id = $1", [id])),
    );
    await expectDenied(
      asUser(u, (q) =>
        q("insert into access_requests (user_id, committee_id, function_title) values (auth.uid(), $1, 'x')", [f.c54]),
      ),
    );
    await expectDenied(asUser(u, (q) => q("delete from access_requests where id = $1", [id])));
    await expectDenied(asUser(f.architect, (q) => q("truncate access_requests")));
    expect((await request(id)).status).toBe("pending");
  });
});

describe("decide_access_request", () => {
  it("utilisateur sans rôle ou chargé 54 → refus", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c54);
    const noRole = await createUser();
    await expectRaise(asUser(noRole, (q) => q(decide, [id, true, null])), "FORBIDDEN");
    await expectDenied(asUser(f.manager54, (q) => q(decide, [id, true, null])));
    await expectDenied(asUser(null, (q) => q(decide, [id, true, null])));
    expect((await request(id)).status).toBe("pending");
  });

  it("l'architecte approuve → rôle créé, statut approved, decided_by, audit", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c54);
    await decideCommitted(f.architect, id, true);
    const r = await request(id);
    expect(r.status).toBe("approved");
    expect(r.decided_by).toBe(f.architect);
    expect(r.decided_at).not.toBeNull();
    expect(r.decision_note).toBe("Note");
    expect(await roleCount(u, f.c54)).toBe(1);
    const granted = await db.query<{ granted_by: string }>(
      "select granted_by from role_assignments where user_id = $1",
      [u],
    );
    expect(granted).toEqual([{ granted_by: f.architect }]);
    const audit = await db.query<{ actor_id: string }>(
      "select actor_id from audit_log where action = 'access_request.approved' and entity_id = $1",
      [id],
    );
    expect(audit).toEqual([{ actor_id: f.architect }]);

    // seconde décision → REQUEST_ALREADY_DECIDED, toujours une seule ligne de rôle
    await expectRaise(
      asUser(f.architect, (q) => q(decide, [id, true, null])),
      "REQUEST_ALREADY_DECIDED",
    );
    await expectRaise(
      asUser(f.architect, (q) => q(decide, [id, false, null])),
      "REQUEST_ALREADY_DECIDED",
    );
    expect(await roleCount(u, f.c54)).toBe(1);
  });

  it("refus → statut rejected, aucun rôle ; le demandeur peut redemander", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c54);
    await decideCommitted(f.architect, id, false);
    const r = await request(id);
    expect(r.status).toBe("rejected");
    expect(r.decided_by).toBe(f.architect);
    expect(await roleCount(u, f.c54)).toBe(0);
    const audit = await db.query(
      "select 1 from audit_log where action = 'access_request.rejected' and entity_id = $1",
      [id],
    );
    expect(audit).toHaveLength(1);
    const again = await asUser(u, (q) => q<{ id: string }>(submit, [f.c54, "Animateur", null]));
    expect(again).toHaveLength(1);
  });

  it("demande inconnue → FORBIDDEN (pas d'oracle d'existence)", async () => {
    const rows = await db.query<{ id: string }>("select gen_random_uuid() id");
    await expectRaise(
      asUser(f.architect, (q) => q(decide, [rows[0].id, true, null])),
      "FORBIDDEN",
    );
  });

  it("deux architectes approuvent en même temps → une seule décision", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c54);
    const t1 = await beginAsUser(f.architect);
    const t2 = await beginAsUser(f.architect2);
    try {
      await t1.q(decide, [id, true, null]);
      const second = t2.q(decide, [id, false, null]);
      second.catch(() => undefined);
      await waitForLockWait();
      await t1.commit();
      await expectRaise(second, "REQUEST_ALREADY_DECIDED");
    } finally {
      await t1.rollback();
      await t2.rollback();
    }
    expect((await request(id)).status).toBe("approved");
    expect(await roleCount(u, f.c54)).toBe(1);
  });

  it("responsable de comité : refusé si la fonction est désactivée ; sinon 54 oui, 57 non", async () => {
    const u54 = await createUser();
    const u57 = await createUser();
    const r54 = await submitCommitted(u54, f.c54);
    const r57 = await submitCommitted(u57, f.c57);
    await expectDenied(asUser(f.committeeManager54, (q) => q(decide, [r54, true, null])));
    await db.query("update platform_settings set committee_managers_enabled = true");
    try {
      // lecture RLS des demandes de son comité seulement
      const visible = await asUser(f.committeeManager54, (q) =>
        q<{ id: string }>("select id from access_requests where id in ($1, $2)", [r54, r57]),
      );
      expect(visible.map((r) => r.id)).toEqual([r54]);
      await decideCommitted(f.committeeManager54, r54, true);
      expect((await request(r54)).status).toBe("approved");
      expect(await roleCount(u54, f.c54)).toBe(1);
      await expectDenied(asUser(f.committeeManager54, (q) => q(decide, [r57, true, null])));
      expect((await request(r57)).status).toBe("pending");
    } finally {
      await db.query("update platform_settings set committee_managers_enabled = false");
    }
  });

  it("personne ne décide de sa propre demande (responsable de comité, architecte)", async () => {
    // Le·la responsable de comité 54 demande le 54 puis tente de s'approuver.
    const own = await submitCommitted(f.committeeManager54, f.c54);
    await db.query("update platform_settings set committee_managers_enabled = true");
    try {
      await expectRaise(
        asUser(f.committeeManager54, (q) => q(decide, [own, true, null])),
        "CANNOT_DECIDE_OWN_REQUEST",
      );
    } finally {
      await db.query("update platform_settings set committee_managers_enabled = false");
    }
    expect((await request(own)).status).toBe("pending");
    expect(await roleCount(f.committeeManager54, f.c54)).toBe(0);
    const ownArch = await submitCommitted(f.architect2, f.c57);
    await expectRaise(
      asUser(f.architect2, (q) => q(decide, [ownArch, true, null])),
      "CANNOT_DECIDE_OWN_REQUEST",
    );
    // un autre architecte peut décider
    await decideCommitted(f.architect, ownArch, false);
    await decideCommitted(f.architect, own, false);
  });

  it("note > 2000 caractères → TEXT_TOO_LONG", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c54);
    await expectRaise(
      asUser(f.architect, (q) => q(decide, [id, true, "x".repeat(2001)])),
      "TEXT_TOO_LONG",
    );
  });

  it("approbation sur un comité désactivé → COMMITTEE_NOT_FOUND ; le refus reste possible", async () => {
    const u = await createUser();
    const id = await submitCommitted(u, f.c57);
    await db.query("update committees set is_active = false where id = $1", [f.c57]);
    try {
      await expectRaise(
        asUser(f.architect, (q) => q(decide, [id, true, null])),
        "COMMITTEE_NOT_FOUND",
      );
      await decideCommitted(f.architect, id, false);
      expect((await request(id)).status).toBe("rejected");
    } finally {
      await db.query("update committees set is_active = true where id = $1", [f.c57]);
    }
  });
});

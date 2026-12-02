import { beforeAll, describe, expect, it } from "vitest";
import { UFOSTREET_DEFAULT_RULES } from "@/domain/scoring/rules";
import { asUser, createUser, db, expectDenied } from "./harness";

let architect: string;
let noRole: string;
let manager54: string;
let manager57: string;
let c54: string;
let c57: string;
let programId: string;
const familyId = "urban";

async function committeeId(code: string): Promise<string> {
  const rows = await db.query<{ id: string }>("select id from committees where code = $1", [code]);
  return rows[0].id;
}

const insertActivity = (
  name: string,
  committee: string | null,
  rule = '{"type":"versus","win":4,"draw":2,"loss":2}',
): [string, unknown[]] =>
  [
    `insert into activities (program_id, family_id, committee_id, name, default_rule)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [programId, familyId, committee, name, rule],
  ];

beforeAll(async () => {
  c54 = await committeeId("54");
  c57 = await committeeId("57");
  programId = (await db.query<{ id: string }>("select id from programs where slug = 'ufostreet'"))[0].id;
  architect = await createUser();
  noRole = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  manager54 = await createUser();
  manager57 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
});

describe("seed du catalogue", () => {
  it("contient 6 familles", async () => {
    const rows = await db.query("select id from activity_families");
    expect(rows).toHaveLength(6);
  });

  it("contient Basket 3c3 avec le barème par défaut", async () => {
    const rows = await db.query<{ default_rule: unknown }>(
      "select default_rule from activities where name = 'Basket 3c3' and committee_id is null",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].default_rule).toEqual(UFOSTREET_DEFAULT_RULES.versus);
    const r = await db.query<{ win: string }>(
      "select default_rule->>'win' as win from activities where name = 'Basket 3c3'",
    );
    expect(r[0].win).toBe("4");
  });

  it("les barèmes seedés correspondent aux constantes TypeScript", async () => {
    const rows = await db.query<{ name: string; default_rule: unknown; default_duration_minutes: number }>(
      `select name, default_rule, default_duration_minutes from activities
       where name in ('Parkour/Workout', 'Talent UFO STREET', '11 Story Insta')`,
    );
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by["Parkour/Workout"].default_rule).toEqual(UFOSTREET_DEFAULT_RULES.winners);
    expect(by["Parkour/Workout"].default_duration_minutes).toBe(20);
    expect(by["Talent UFO STREET"].default_rule).toEqual(UFOSTREET_DEFAULT_RULES.ranking);
    expect(by["Talent UFO STREET"].default_duration_minutes).toBe(30);
    expect(by["11 Story Insta"].default_rule).toEqual(UFOSTREET_DEFAULT_RULES.contract);
  });
});

describe("RLS catalogue", () => {
  it("le chargé 54 crée une activité pour son comité", async () => {
    await asUser(manager54, (q) => q(...insertActivity("Boxe anglaise", c54)));
  });

  it("le chargé 54 ne crée pas pour le comité 57", async () => {
    await expectDenied(asUser(manager54, (q) => q(...insertActivity("Rugby", c57))));
  });

  it("le chargé 54 ne crée pas d'activité officielle", async () => {
    await expectDenied(asUser(manager54, (q) => q(...insertActivity("Officielle pirate", null))));
  });

  it("le chargé 54 ne déplace pas une activité vers un autre comité", async () => {
    await db.query(...insertActivity("Badminton", c54));
    await expectDenied(
      asUser(manager54, (q) =>
        q("update activities set committee_id = $1 where name = 'Badminton'", [c57]),
      ),
    );
  });

  it("le chargé 54 ne change pas l'auteur d'une activité, l'architecte le peut", async () => {
    await db.query(...insertActivity("Auteur fixe", c54));
    await db.query("update activities set created_by = $1 where name = 'Auteur fixe'", [manager54]);
    await expectDenied(
      asUser(manager54, (q) => q("update activities set created_by = $1 where name = 'Auteur fixe'", [noRole])),
    );
    await expectDenied(
      asUser(manager54, (q) => q("update activities set created_by = null where name = 'Auteur fixe'")),
    );
    const own = await asUser(manager54, (q) =>
      q("update activities set description = 'ok' where name = 'Auteur fixe' returning id"),
    );
    expect(own).toHaveLength(1);
    const byArchitect = await asUser(architect, (q) =>
      q("update activities set created_by = $1 where name = 'Auteur fixe' returning id", [noRole]),
    );
    expect(byArchitect).toHaveLength(1);
  });

  it("le chargé 54 ne modifie pas une activité officielle", async () => {
    const rows = await asUser(manager54, (q) =>
      q("update activities set description = 'x' where name = 'Panna' and committee_id is null returning id"),
    );
    expect(rows).toHaveLength(0);
  });

  it("le chargé 57 ne voit pas l'activité personnalisée du 54 ; anon voit les officielles", async () => {
    await db.query(...insertActivity("Accrosport", c54));
    const m57 = await asUser(manager57, (q) => q("select name from activities where name = 'Accrosport'"));
    expect(m57).toHaveLength(0);
    const m54 = await asUser(manager54, (q) => q("select name from activities where name = 'Accrosport'"));
    expect(m54).toHaveLength(1);
    const anon = await asUser(null, (q) => q("select name from activities"));
    expect(anon.length).toBeGreaterThan(30);
    expect(anon.map((r) => (r as { name: string }).name)).not.toContain("Accrosport");
  });

  it("anon ne peut pas écrire", async () => {
    await expectDenied(asUser(null, (q) => q(...insertActivity("Anon", null))));
  });

  it("refuse un barème de type inconnu (23514)", async () => {
    await expect(db.query(...insertActivity("Invalide", null, '{"type":"x"}'))).rejects.toMatchObject({
      code: "23514",
    });
  });

  it("seul l'architecte écrit dans les familles", async () => {
    await expectDenied(
      asUser(manager54, (q) => q("insert into activity_families values ('x', 'X', 9, true)")),
    );
    const fam = await asUser(null, (q) => q("select id from activity_families"));
    expect(fam).toHaveLength(6);
  });

  it("lecture authentifiée du catalogue officiel", async () => {
    for (const u of [manager54, noRole]) {
      const rows = await asUser(u, (q) =>
        q("select id from activities where name = 'Basket 3c3' and committee_id is null"),
      );
      expect(rows).toHaveLength(1);
    }
  });

  it("une activité officielle archivée n'est visible que de l'architecte", async () => {
    await db.query(
      `insert into activities (program_id, family_id, committee_id, name, default_rule, is_archived)
       values ($1, $2, null, 'Archivée officielle', '{"type":"versus","win":4,"draw":2,"loss":2}', true)`,
      [programId, familyId],
    );
    const sql = "select id from activities where name = 'Archivée officielle'";
    expect(await asUser(manager54, (q) => q(sql))).toHaveLength(0);
    expect(await asUser(null, (q) => q(sql))).toHaveLength(0);
    expect(await asUser(architect, (q) => q(sql))).toHaveLength(1);
  });

  it("les familles sont lisibles par un utilisateur authentifié", async () => {
    expect(await asUser(noRole, (q) => q("select id from activity_families"))).toHaveLength(6);
  });

  it("un chargé ne peut pas attribuer une activité à un autre profil", async () => {
    await expectDenied(
      asUser(manager54, (q) =>
        q(
          `insert into activities (program_id, family_id, committee_id, name, default_rule, created_by)
           values ($1, $2, $3, 'Usurpée', '{"type":"versus","win":4,"draw":2,"loss":2}', $4)`,
          [programId, familyId, c54, manager57],
        ),
      ),
    );
  });

  it("created_by prend l'identité du chargé par défaut", async () => {
    const rows = await asUser(manager54, (q) =>
      q<{ created_by: string }>(
        `insert into activities (program_id, family_id, committee_id, name, default_rule)
         values ($1, $2, $3, 'Auto-attribuée', '{"type":"versus","win":4,"draw":2,"loss":2}')
         returning created_by`,
        [programId, familyId, c54],
      ),
    );
    expect(rows[0].created_by).toBe(manager54);
  });
});

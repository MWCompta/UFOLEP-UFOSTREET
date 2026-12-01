import { beforeAll, describe, expect, it } from "vitest";
import { UFOSTREET_DEFAULT_RULES } from "@/domain/scoring/rules";
import { asUser, createUser, db, expectDenied } from "./harness";

let manager54: string;
let manager57: string;
let c54: string;
let c57: string;
let programId: string;
let familyId = "urban";

async function committeeId(code: string): Promise<string> {
  const rows = await db.query<{ id: string }>("select id from committees where code = $1", [code]);
  return rows[0].id;
}

const insertActivity = (name: string, committee: string | null, rule = '{"type":"versus","win":4,"draw":2,"loss":2}') =>
  [
    `insert into activities (program_id, family_id, committee_id, name, default_rule)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [programId, familyId, committee, name, rule],
  ] as const;

beforeAll(async () => {
  c54 = await committeeId("54");
  c57 = await committeeId("57");
  programId = (await db.query<{ id: string }>("select id from programs where slug = 'ufostreet'"))[0].id;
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
});

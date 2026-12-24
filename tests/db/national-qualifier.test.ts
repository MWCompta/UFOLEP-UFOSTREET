import { beforeAll, describe, expect, it } from "vitest";
import { beginAsUser, createUser, db, expectRaise } from "./harness";

// Option « tournoi qualifiant pour la finale nationale » (migration 20261228002000_national_qualifier) :
// settings.nationalQualifier = false refuse toute qualification nationale ; le passage à false
// est refusé tant qu'une qualification est confirmée ; duplicate_tournament recopie la clé.

type Fixtures = { manager54: string; c54: string; programId: string; seasonId: string };
type Seeded = { id: string; category: string; team: string };

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function callAs<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

const CONFIRM = "select public.confirm_national_qualification($1, $2, $3, false, null)";
const CANCEL = "select public.cancel_national_qualification($1, $2)";
const SET_QUALIFIER = "update tournaments set settings = settings || jsonb_build_object('nationalQualifier', $2::boolean) where id = $1";

const confirm = (s: Seeded) => callAs(f.manager54, CONFIRM, [s.id, s.category, s.team]);
const cancel = (s: Seeded) => callAs(f.manager54, CANCEL, [s.id, s.category]);
const setQualifier = (s: Seeded, value: boolean) => callAs(f.manager54, SET_QUALIFIER, [s.id, value]);
const qualifications = (s: Seeded) =>
  db.query<{ team_id: string }>("select team_id from national_qualifications where tournament_id = $1", [s.id]);

/** Tournoi terminé : une catégorie, une équipe présente. `nationalQualifier` absent si undefined. */
async function seed(nationalQualifier?: boolean): Promise<Seeded> {
  const settings: Record<string, unknown> = {
    registration: {
      online: true, closesAt: null, maxTeams: null, waitlist: true, minPlayers: 3, maxPlayers: 8,
      requireImageConsent: false, requireAffiliation: false, requireReferentPhone: false,
    },
    defaultDurationMinutes: 10, ruptures: 0, storyChallenge: true, coachCards: true, forfeitPoints: 0,
    tieBreakers: ["points", "draw"],
  };
  if (nationalQualifier !== undefined) settings.nationalQualifier = nationalQualifier;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi qualifiant', 'rdv', '2030-06-20', '2030-06-20', $5, '{"mode":"final"}', 'finished')
     returning id`,
    [f.c54, f.programId, f.seasonId, `nq-${crypto.randomUUID().slice(0, 12)}`, JSON.stringify(settings)],
  );
  const category = (
    await one<{ id: string }>(
      "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'Mixte', 0) returning id",
      [t.id],
    )
  ).id;
  const team = (
    await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, 1, 'Équipe 1', 'Sam Durand', 'sam@example.org', 'present', 'online') returning id`,
      [t.id, category],
    )
  ).id;
  return { id: t.id, category, team };
}

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  f = { manager54, c54, programId, seasonId };
});

describe("tournoi qualifiant pour la finale nationale", () => {
  it("non qualifiant : confirmation et annulation refusées (NOT_NATIONAL_QUALIFIER)", async () => {
    const s = await seed(false);
    await expectRaise(confirm(s), "NOT_NATIONAL_QUALIFIER");
    await expectRaise(cancel(s), "NOT_NATIONAL_QUALIFIER");
    expect(await qualifications(s)).toEqual([]);
  });

  it("réglage absent (tournoi existant) : qualification acceptée comme aujourd'hui", async () => {
    const s = await seed();
    await confirm(s);
    expect(await qualifications(s)).toEqual([{ team_id: s.team }]);
  });

  it("passage à « non » refusé tant qu'une qualification est confirmée, accepté après annulation", async () => {
    const s = await seed(true);
    await confirm(s);
    await expectRaise(setQualifier(s, false), "QUALIFICATIONS_EXIST");
    expect(await qualifications(s)).toEqual([{ team_id: s.team }]);
    await cancel(s);
    await setQualifier(s, false);
    const row = await one<{ v: string }>("select settings ->> 'nationalQualifier' v from tournaments where id = $1", [s.id]);
    expect(row.v).toBe("false");
    await expectRaise(confirm(s), "NOT_NATIONAL_QUALIFIER");
  });

  it("repassé à « oui » : la qualification redevient possible", async () => {
    const s = await seed(false);
    await setQualifier(s, true);
    await confirm(s);
    expect(await qualifications(s)).toEqual([{ team_id: s.team }]);
    // Autre réglage modifié, valeur inchangée (true) : aucune gêne malgré la qualification.
    await callAs(f.manager54, "update tournaments set settings = settings || '{\"ruptures\": 1}' where id = $1", [s.id]);
  });

  it("autre modification d'un tournoi déjà non qualifiant : pas de QUALIFICATIONS_EXIST", async () => {
    const s = await seed(false);
    await callAs(f.manager54, "update tournaments set settings = settings || '{\"ruptures\": 2}' where id = $1", [s.id]);
    expect((await one<{ v: string }>("select settings ->> 'ruptures' v from tournaments where id = $1", [s.id])).v).toBe("2");
  });

  it("duplicate_tournament recopie le réglage", async () => {
    const s = await seed(false);
    const copy = (
      await callAs<{ id: string }>(f.manager54, "select public.duplicate_tournament($1, $2, $3, $4, $5) id", [
        s.id,
        "Copie non qualifiante",
        "2031-04-10",
        "2031-04-10",
        `nq-copie-${crypto.randomUUID().slice(0, 8)}`,
      ])
    )[0].id;
    const row = await one<{ v: unknown }>("select settings -> 'nationalQualifier' v from tournaments where id = $1", [copy]);
    expect(row.v).toBe(false);
  });
});

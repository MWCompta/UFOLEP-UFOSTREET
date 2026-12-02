import { beforeAll, describe, expect, it } from "vitest";
import { asUser, beginAsUser, createUser, db, expectRaise } from "./harness";

type Fixtures = {
  architect: string;
  manager54: string;
  manager57: string;
  c54: string;
  programId: string;
  seasonId: string;
  activityIds: string[];
};

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

const uniq = () => crypto.randomUUID().slice(0, 12);

/** Tournoi source : 2 catégories, 2 ateliers (activités distinctes), 1 équipe + 1 joueur·se. */
async function seedSource(activityIds = f.activityIds.slice(0, 2)) {
  const settings = { defaultDurationMinutes: 12, ruptures: 3, coachCards: false, forfeitPoints: 1 };
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, location, description, settings, finals, status)
     values ($1, $2, (select id from seasons where not is_current limit 1), $3, 'Source', 'final_departmental',
       '2026-04-10', '2026-04-11', 'Gymnase A', 'Description source', $4, '{"mode":"semi_final"}', 'finished')
     returning id`,
    [f.c54, f.programId, `src-${uniq()}`, JSON.stringify(settings)],
  );
  const cats = [
    ["11-14 ans", 2013, 2016, "mixed", 0],
    ["11-14 ans féminin", 2013, 2016, "female", 1],
  ] as const;
  const catIds: string[] = [];
  for (const [label, min, max, rule, order] of cats) {
    catIds.push(
      (
        await one<{ id: string }>(
          `insert into tournament_categories (tournament_id, label, birth_year_min, birth_year_max, gender_rule, sort_order)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [t.id, label, min, max, rule, order],
        )
      ).id,
    );
  }
  let i = 0;
  for (const activityId of activityIds) {
    await db.query(
      `insert into workshops (tournament_id, activity_id, label, location_label, educators, rule, duration_minutes, sort_order)
       values ($1, $2, $3, 'Terrain ' || $4::text, 'Alex', $5, $6, $7)`,
      [t.id, activityId, `Atelier ${i}`, i, JSON.stringify({ type: i === 0 ? "versus" : "ranking" }), 8 + i, i],
    );
    i++;
  }
  const team = await one<{ id: string }>(
    `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
     values ($1, $2, 1, 'Équipe source', 'Sam', 'sam@example.org', 'confirmed', 'online') returning id`,
    [t.id, catIds[0]],
  );
  await db.query(
    `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city, parental_consent, image_consent)
     values ($1, 'Martin', 'Lina', '2014-05-12', 'rue des Lilas', '54000', 'Nancy', true, true)`,
    [team.id],
  );
  return t.id;
}

const DUP = "select public.duplicate_tournament($1, $2, $3, $4, $5) id";
const dupArgs = (src: string, over: Partial<{ name: string; start: string; end: string; slug: string }> = {}) => [
  src,
  over.name ?? "Copie 2027",
  over.start ?? "2027-04-10",
  over.end ?? "2027-04-11",
  over.slug ?? `copie-${uniq()}`,
];

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  // Saison non courante pour la source : la copie doit passer en saison courante.
  await db.query(
    `insert into seasons (label, starts_on, ends_on, is_current)
     select 'Ancienne saison test', '2025-09-01', '2026-08-31', false
     where not exists (select 1 from seasons where not is_current)`,
  );
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const activityIds = (
    await db.query<{ id: string }>(
      "select id from activities where program_id = $1 and committee_id is null and not is_archived order by name limit 4",
      [programId],
    )
  ).map((r) => r.id);
  const architect = await createUser();
  const manager54 = await createUser();
  const manager57 = await createUser();
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { architect, manager54, manager57, c54, programId, seasonId, activityIds };
});

describe("duplicate_tournament", () => {
  it("copie : date limite d'inscription remise à null, onglets « configurés » à false, le reste conservé", async () => {
    const src = await seedSource();
    const registration = {
      online: true,
      closesAt: "2026-04-01T18:00:00.000Z",
      maxTeams: 12,
      waitlist: false,
      minPlayers: 4,
      maxPlayers: 6,
      requireImageConsent: true,
      requireAffiliation: false,
      requireReferentPhone: true,
    };
    await db.query(
      `update tournaments set settings = settings || jsonb_build_object('registration', $2::jsonb,
         'configured', '{"format": true, "registration": true}'::jsonb) where id = $1`,
      [src, JSON.stringify(registration)],
    );
    const tx = await beginAsUser(f.manager54);
    let copyId: string;
    try {
      copyId = (await tx.q<{ id: string }>(DUP, dupArgs(src)))[0].id;
      await tx.commit();
    } finally {
      await tx.rollback();
    }
    const copy = await one<{ settings: Record<string, unknown> }>("select settings from tournaments where id = $1", [copyId]);
    const source = await one<{ settings: Record<string, unknown> }>("select settings from tournaments where id = $1", [src]);
    expect(copy.settings).toEqual({
      ...source.settings,
      registration: { ...registration, closesAt: null },
      configured: { format: false, registration: false },
    });
    // La source n'est pas modifiée.
    expect(source.settings.registration).toEqual(registration);
    expect(source.settings.configured).toEqual({ format: true, registration: true });
  });

  it("copie réglages, catégories et ateliers, sans équipe ni joueur·se ; brouillon, saison courante", async () => {
    const src = await seedSource();
    const tx = await beginAsUser(f.manager54);
    let copyId: string;
    try {
      copyId = (await tx.q<{ id: string }>(DUP, dupArgs(src, { slug: `copie-${uniq()}` })))[0].id;
      await tx.commit();
    } finally {
      await tx.rollback();
    }

    const copy = await one<Record<string, unknown>>("select * from tournaments where id = $1", [copyId]);
    const source = await one<Record<string, unknown>>("select * from tournaments where id = $1", [src]);
    expect(copy.status).toBe("draft");
    expect(copy.season_id).toBe(f.seasonId);
    expect(source.season_id).not.toBe(f.seasonId);
    expect(copy.created_by).toBe(f.manager54);
    expect(copy.committee_id).toBe(source.committee_id);
    expect(copy.program_id).toBe(source.program_id);
    expect(copy.settings).toEqual(source.settings);
    expect(copy.finals).toEqual(source.finals);
    expect(copy.event_type).toBe("final_departmental");
    expect(copy.location).toBe("Gymnase A");
    expect(copy.description).toBe("Description source");
    expect(copy.name).toBe("Copie 2027");

    const cols = "label, birth_year_min, birth_year_max, gender_rule, sort_order";
    const catsOf = (id: string) =>
      db.query(`select ${cols} from tournament_categories where tournament_id = $1 order by sort_order`, [id]);
    expect(await catsOf(copyId)).toEqual(await catsOf(src));
    expect((await catsOf(copyId)).length).toBe(2);

    const wcols = "activity_id, label, location_label, educators, rule, duration_minutes, sort_order";
    const wsOf = (id: string) =>
      db.query(`select ${wcols} from workshops where tournament_id = $1 order by sort_order`, [id]);
    expect(await wsOf(copyId)).toEqual(await wsOf(src));
    expect((await wsOf(copyId)).length).toBe(2);

    expect((await one<{ n: number }>("select count(*)::int n from teams where tournament_id = $1", [copyId])).n).toBe(0);
    expect(
      (await one<{ n: number }>(
        "select count(*)::int n from players p join teams t on t.id = p.team_id where t.tournament_id = $1",
        [copyId],
      )).n,
    ).toBe(0);
    expect(
      (await one<{ n: number }>("select count(*)::int n from staff_tokens where tournament_id = $1", [copyId])).n,
    ).toBe(0);
    // La source est intacte.
    expect((await one<{ n: number }>("select count(*)::int n from teams where tournament_id = $1", [src])).n).toBe(1);

    const audit = await db.query<{ actor_id: string; details: Record<string, unknown> }>(
      "select actor_id, details from audit_log where action = 'tournament.duplicated' and entity_id = $1",
      [copyId],
    );
    expect(audit.length).toBe(1);
    expect(audit[0].actor_id).toBe(f.manager54);
    expect(audit[0].details).toEqual({ source_id: src, tournament_id: copyId });
  });

  it("l'architecte peut dupliquer n'importe quel tournoi", async () => {
    const src = await seedSource();
    await asUser(f.architect, async (q) => {
      const id = (await q<{ id: string }>(DUP, dupArgs(src)))[0].id;
      expect(id).toBeTruthy();
    });
  });

  it("chargé d'un autre comité (57) ou tournoi inconnu : FORBIDDEN", async () => {
    const src = await seedSource();
    await asUser(f.manager57, (q) => expectRaise(q(DUP, dupArgs(src)), "FORBIDDEN"));
    await asUser(f.manager54, (q) =>
      expectRaise(q(DUP, dupArgs(crypto.randomUUID())), "FORBIDDEN"),
    );
  });

  it("slug déjà pris : SLUG_TAKEN ; slug mal formé : INVALID_SLUG", async () => {
    const src = await seedSource();
    const taken = `pris-${uniq()}`;
    await db.query(
      `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, settings, finals)
       values ($1, $2, $3, $4, 'Occupé', 'rdv', '2027-01-01', '2027-01-01', '{}', '{}')`,
      [f.c54, f.programId, f.seasonId, taken],
    );
    await asUser(f.manager54, (q) =>
      expectRaise(q(DUP, dupArgs(src, { slug: taken })), "SLUG_TAKEN"),
    );
    await asUser(f.manager54, (q) =>
      expectRaise(q(DUP, dupArgs(src, { slug: "Mauvais Slug" })), "INVALID_SLUG"),
    );
  });

  it("nom ou dates invalides : INVALID_TOURNAMENT", async () => {
    const src = await seedSource();
    await asUser(f.manager54, (q) =>
      expectRaise(q(DUP, dupArgs(src, { name: "ab" })), "INVALID_TOURNAMENT"),
    );
    await asUser(f.manager54, (q) =>
      expectRaise(q(DUP, dupArgs(src, { name: "x".repeat(121) })), "INVALID_TOURNAMENT"),
    );
    await asUser(f.manager54, (q) =>
      expectRaise(q(DUP, dupArgs(src, { start: "2027-04-12", end: "2027-04-11" })), "INVALID_TOURNAMENT"),
    );
  });

  it("anon : exécution refusée", async () => {
    const src = await seedSource();
    await asUser(null, async (q) => {
      await expect(q(DUP, dupArgs(src))).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("un atelier dont l'activité est archivée n'est pas copié (la copie a un atelier de moins)", async () => {
    // Activité propre à ce test, archivée après la création de la source.
    const act = await one<{ id: string }>(
      `insert into activities (program_id, family_id, committee_id, name, default_rule)
       select program_id, family_id, null, 'À archiver ' || $2::text, default_rule
       from activities where id = $1 returning id`,
      [f.activityIds[0], uniq()],
    );
    const src = await seedSource([f.activityIds[0], act.id]);
    await db.query("update activities set is_archived = true where id = $1", [act.id]);

    const tx = await beginAsUser(f.manager54);
    let copyId: string;
    try {
      copyId = (await tx.q<{ id: string }>(DUP, dupArgs(src)))[0].id;
      await tx.commit();
    } finally {
      await tx.rollback();
    }
    const n = (id: string) =>
      one<{ n: number }>("select count(*)::int n from workshops where tournament_id = $1", [id]).then((r) => r.n);
    expect(await n(src)).toBe(2);
    expect(await n(copyId)).toBe(1);
  });
});

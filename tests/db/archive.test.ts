import { beforeAll, describe, expect, it } from "vitest";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Archivage (migration 20261228002100_archive) : manuel (chargé ou architecte), automatique
// (pg_cron, 30 jours après la plus tardive de la fin prévue et de la clôture réelle), suspendu
// (tournoi qualifiant, catégorie avec équipe éligible sans qualifiée), en lot (architecte), et
// lecture seule d'un tournoi archivé.

type Fixtures = {
  manager54: string;
  manager57: string;
  architect: string;
  c54: string;
  c57: string;
  programId: string;
  seasonId: string;
  otherSeasonId: string;
  activity: string;
};

type Seeded = { id: string; category: string; team: string; player: string; workshop: string };

type SeedOptions = {
  status?: string;
  /** Décalage de la date de fin par rapport à aujourd'hui (Paris), en jours (défaut -31). */
  endsInDays?: number;
  nationalQualifier?: boolean;
  /** Statut de l'unique équipe (défaut present). */
  teamStatus?: string;
  committee?: string;
  season?: string;
  /** Auteur (profil) du tournoi. */
  createdBy?: string;
};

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

const TODAY = "(now() at time zone 'Europe/Paris')::date";

const status = async (id: string) =>
  (await one<{ status: string }>("select status from tournaments where id = $1", [id])).status;

/** Tournoi (terminé par défaut) : une catégorie, un atelier, une équipe et un·e joueur·se. */
async function seed(o: SeedOptions = {}): Promise<Seeded> {
  const settings: Record<string, unknown> = {
    registration: {
      online: true,
      closesAt: null,
      maxTeams: null,
      waitlist: true,
      minPlayers: 3,
      maxPlayers: 8,
      requireImageConsent: false,
      requireAffiliation: false,
      requireReferentPhone: false,
    },
    defaultDurationMinutes: 10,
    ruptures: 0,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    tieBreakers: ["points", "draw"],
  };
  if (o.nationalQualifier !== undefined) settings.nationalQualifier = o.nationalQualifier;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status, created_by)
     values ($1, $2, $3, $4, 'Tournoi archivage', 'rdv', ${TODAY} + $5::int, ${TODAY} + $5::int, $6,
       '{"mode":"final"}', $7, $8)
     returning id`,
    [
      o.committee ?? f.c54,
      f.programId,
      o.season ?? f.seasonId,
      `ar-${crypto.randomUUID().slice(0, 12)}`,
      o.endsInDays ?? -31,
      JSON.stringify(settings),
      o.status === "archived" ? "finished" : (o.status ?? "finished"),
      o.createdBy ?? null,
    ],
  );
  const category = (
    await one<{ id: string }>(
      "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'Mixte', 0) returning id",
      [t.id],
    )
  ).id;
  const workshop = (
    await one<{ id: string }>(
      `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes)
       values ($1, $2, 'Foot', 'Terrain 1', '{"type":"versus"}', 10) returning id`,
      [t.id, f.activity],
    )
  ).id;
  const team = (
    await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, 1, 'Équipe 1', 'Sam Durand', 'sam@example.org', $3, 'online') returning id`,
      [t.id, category, o.teamStatus ?? "present"],
    )
  ).id;
  const player = (
    await one<{ id: string }>(
      `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city, parental_consent, image_consent)
       values ($1, 'Durand', 'Lou', '2010-03-04', '1 rue des Lilas', '54000', 'Nancy', true, true) returning id`,
      [team],
    )
  ).id;
  // Archivé : rien ne peut plus y être ajouté, on archive en dernier.
  if (o.status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, category, team, player, workshop };
}

/** Clôture réelle (journal du chrono) il y a `daysAgo` jours. */
const closedDaysAgo = (s: Seeded, daysAgo: number) =>
  db.query(
    "insert into live_events (tournament_id, kind, status, at) values ($1, 'status', 'finished', now() - $2::int * interval '1 day')",
    [s.id, daysAgo],
  );

const qualify = (s: Seeded) =>
  db.query(
    "insert into national_qualifications (tournament_id, category_id, team_id, designated) values ($1, $2, $3, false)",
    [s.id, s.category, s.team],
  );

const hex64 = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

const ARCHIVE = "select public.archive_tournament($1)";
const ARCHIVE_MANY = "select public.archive_tournaments($1::uuid[]) n";
const SUSPENDED_LIST = "select public.archive_suspended_list($1, $2) v";

const autoArchive = async () => (await one<{ n: number }>("select public.auto_archive_tournaments() n")).n;

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const otherSeasonId = (
    await one<{ id: string }>(
      `insert into seasons (label, starts_on, ends_on, is_current)
       values ('Archivage ${crypto.randomUUID().slice(0, 6)}', '2001-09-01', '2002-08-31', false) returning id`,
    )
  ).id;
  const activity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [
      programId,
    ])
  ).id;
  const manager54 = await createUser();
  const manager57 = await createUser();
  const architect = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $3), ($2, 'tournament_manager', $4)`,
    [manager54, manager57, c54, c57],
  );
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  f = { manager54, manager57, architect, c54, c57, programId, seasonId, otherSeasonId, activity };
});

describe("archivage manuel", () => {
  it("par le chargé : statut archivé, accès staff révoqués, tracé", async () => {
    const s = await seed({ endsInDays: 0 });
    const active = await one<{ id: string }>(
      `insert into staff_tokens (tournament_id, token_hash, label, staff_role, workshop_ids, expires_at)
       values ($1, $2, 'Accès', 'scorer', '{}', now() + interval '1 day') returning id`,
      [s.id, hex64()],
    );
    const revokedAt = "2030-01-01T00:00:00Z";
    const old = await one<{ id: string }>(
      `insert into staff_tokens (tournament_id, token_hash, label, staff_role, workshop_ids, expires_at, revoked_at)
       values ($1, $2, 'Ancien', 'scorer', '{}', now() + interval '1 day', $3) returning id`,
      [s.id, hex64(), revokedAt],
    );
    await callAs(f.manager54, ARCHIVE, [s.id]);
    expect(await status(s.id)).toBe("archived");
    const tokens = await db.query<{ id: string; revoked: boolean; unchanged: boolean }>(
      "select id, revoked_at is not null revoked, revoked_at = $2 unchanged from staff_tokens where tournament_id = $1 order by label",
      [s.id, revokedAt],
    );
    expect(tokens).toEqual([
      { id: active.id, revoked: true, unchanged: false },
      { id: old.id, revoked: true, unchanged: true },
    ]);
    const audit = await db.query<{ actor_id: string | null; details: unknown }>(
      "select actor_id, details from audit_log where action = 'tournament.status_changed' and entity_id = $1",
      [s.id],
    );
    expect(audit).toEqual([{ actor_id: f.manager54, details: { from: "finished", to: "archived" } }]);
  });

  it("changement de statut direct (onglet Infos) : accès staff révoqués aussi", async () => {
    const s = await seed();
    await db.query(
      `insert into staff_tokens (tournament_id, token_hash, label, staff_role, workshop_ids, expires_at)
       values ($1, $2, 'Accès', 'reception', '{}', now() + interval '1 day')`,
      [s.id, hex64()],
    );
    await callAs(f.manager54, "update tournaments set status = 'archived' where id = $1", [s.id]);
    expect(
      await db.query("select revoked_at is not null revoked from staff_tokens where tournament_id = $1", [s.id]),
    ).toEqual([{ revoked: true }]);
  });

  it("par l'architecte, même suspendu (qualification non confirmée)", async () => {
    const s = await seed({ endsInDays: -40 });
    expect((await one<{ v: boolean }>("select public.archive_suspended($1) v", [s.id])).v).toBe(true);
    await callAs(f.architect, ARCHIVE, [s.id]);
    expect(await status(s.id)).toBe("archived");
  });

  it("par le chargé d'un autre comité (FORBIDDEN) ou sans session : refusé", async () => {
    const s = await seed();
    await expectRaise(callAs(f.manager57, ARCHIVE, [s.id]), "FORBIDDEN");
    await expectDenied(callAs(null, ARCHIVE, [s.id]));
    expect(await status(s.id)).toBe("finished");
  });

  it("tournoi non terminé ou déjà archivé : INVALID_STATUS_TRANSITION", async () => {
    for (const st of ["in_progress", "archived"]) {
      const s = await seed({ status: st });
      await expectRaise(callAs(f.manager54, ARCHIVE, [s.id]), "INVALID_STATUS_TRANSITION");
      expect(await status(s.id)).toBe(st);
    }
  });
});

describe("tournoi archivé en lecture seule", () => {
  it("informations et réglages (dont l'option qualifiant) : ARCHIVED, même pour l'architecte", async () => {
    const s = await seed({ status: "archived" });
    await expectRaise(callAs(f.manager54, "update tournaments set name = 'Autre' where id = $1", [s.id]), "ARCHIVED");
    await expectRaise(
      callAs(
        f.architect,
        "update tournaments set settings = settings || '{\"nationalQualifier\": false}' where id = $1",
        [s.id],
      ),
      "ARCHIVED",
    );
    // Changement de statut : la garde des transitions répond la première.
    await expectRaise(
      db.query("update tournaments set status = 'finished' where id = $1", [s.id]),
      "INVALID_STATUS_TRANSITION",
    );
  });

  it("suppression du compte de l'auteur : created_by remis à null (clé étrangère), rien d'autre", async () => {
    const author = await createUser();
    const s = await seed({ status: "archived", createdBy: author });
    await db.query("delete from auth.users where id = $1", [author]);
    expect(await one("select status, created_by from tournaments where id = $1", [s.id])).toEqual({
      status: "archived",
      created_by: null,
    });
    // Une autre modification reste refusée, même accompagnée de created_by remis à null.
    const other = await seed({ status: "archived", createdBy: await createUser() });
    await expectRaise(
      db.query("update tournaments set created_by = null, name = 'Autre' where id = $1", [other.id]),
      "ARCHIVED",
    );
  });

  it("nouvel accès staff : ARCHIVED", async () => {
    const s = await seed({ status: "archived" });
    await expectRaise(
      callAs(f.manager54, "select public.create_staff_token($1, $2, 'Accès', 'scorer', '{}', null)", [s.id, hex64()]),
      "ARCHIVED",
    );
    expect(await db.query("select 1 from staff_tokens where tournament_id = $1", [s.id])).toEqual([]);
  });

  it("catégories et ateliers : ARCHIVED", async () => {
    const s = await seed({ status: "archived" });
    await expectRaise(
      callAs(f.manager54, "update tournament_categories set label = 'Autre' where id = $1", [s.category]),
      "ARCHIVED",
    );
    await expectRaise(
      callAs(
        f.manager54,
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'Nouvelle', 1)",
        [s.id],
      ),
      "ARCHIVED",
    );
    await expectRaise(
      callAs(f.manager54, "update workshops set label = 'Autre' where id = $1", [s.workshop]),
      "ARCHIVED",
    );
    await expectRaise(callAs(f.manager54, "delete from workshops where id = $1", [s.workshop]), "ARCHIVED");
  });

  it("équipes et joueur·ses : ARCHIVED (ou gel existant)", async () => {
    const s = await seed({ status: "archived" });
    await expectRaise(callAs(f.manager54, "update teams set name = 'Autre nom' where id = $1", [s.team]), "ARCHIVED");
    await expectRaise(callAs(f.manager54, "delete from teams where id = $1", [s.team]), "TOURNAMENT_FINISHED");
    await expectRaise(callAs(f.manager54, "update players set city = 'Metz' where id = $1", [s.player]), "ARCHIVED");
    await expectRaise(callAs(f.manager54, "delete from players where id = $1", [s.player]), "ARCHIVED");
    expect(await one("select name from teams where id = $1", [s.team])).toEqual({ name: "Équipe 1" });
    expect(await one("select city from players where id = $1", [s.player])).toEqual({ city: "Nancy" });
  });

  it("planning et résultats : refusés", async () => {
    const s = await seed();
    await db.query(
      `insert into schedules (tournament_id, scenario, round_minutes, status, published_snapshot, published_version)
       values ($1, 'single_day', 10, 'published', '{}', 1)`,
      [s.id],
    );
    await db.query("update tournaments set status = 'archived' where id = $1", [s.id]);
    await expectRaise(callAs(f.manager54, "select public.unpublish_schedule($1)", [s.id]), "ARCHIVED");
    await expectRaise(
      callAs(f.manager54, "select public.save_schedule($1, 0, '{}'::jsonb)", [s.id]),
      "SCHEDULE_TOURNAMENT_CLOSED",
    );
    await expectRaise(
      callAs(f.manager54, "select public.set_tie_draw($1, $2, $3::uuid[])", [s.id, s.category, [s.team]]),
      "RESULTS_CLOSED",
    );
    // Saisie et correction des rencontres d'un tournoi archivé : déjà couvertes (closure.test.ts).
  });
});

describe("archivage automatique", () => {
  it("fin il y a 31 jours, sans clôture tracée : archivé, tracé sans auteur", async () => {
    const s = await seed({ endsInDays: -31 });
    await qualify(s);
    expect(await autoArchive()).toBeGreaterThanOrEqual(1);
    expect(await status(s.id)).toBe("archived");
    expect(
      await db.query("select actor_id from audit_log where action = 'tournament.status_changed' and entity_id = $1", [
        s.id,
      ]),
    ).toEqual([{ actor_id: null }]);
  });

  it("fin il y a 30 jours : pas encore", async () => {
    const s = await seed({ endsInDays: -30 });
    await qualify(s);
    await autoArchive();
    expect(await status(s.id)).toBe("finished");
  });

  it("fin il y a 31 jours mais clôture il y a 10 jours : non archivé, échéance dans 20 jours", async () => {
    const s = await seed({ endsInDays: -31 });
    await qualify(s);
    await closedDaysAgo(s, 40);
    await closedDaysAgo(s, 10);
    await autoArchive();
    expect(await status(s.id)).toBe("finished");
    const due = await one<{ ok: boolean }>(`select public.archive_due_on($1) = ${TODAY} + 20 ok`, [s.id]);
    expect(due.ok).toBe(true);
  });

  it("clôture ancienne (avant la fin prévue) : la fin prévue l'emporte", async () => {
    const s = await seed({ endsInDays: -31 });
    await closedDaysAgo(s, 60);
    const due = await one<{ ok: boolean }>(`select public.archive_due_on($1) = ${TODAY} - 1 ok`, [s.id]);
    expect(due.ok).toBe(true);
  });

  it("qualifiant, catégorie avec équipe présente sans qualifiée : suspendu", async () => {
    const s = await seed({ endsInDays: -31 });
    expect((await one<{ v: boolean }>("select public.archive_suspended($1) v", [s.id])).v).toBe(true);
    await autoArchive();
    expect(await status(s.id)).toBe("finished");
  });

  it("même cas, tournoi non qualifiant : archivé", async () => {
    const s = await seed({ endsInDays: -31, nationalQualifier: false });
    expect((await one<{ v: boolean }>("select public.archive_suspended($1) v", [s.id])).v).toBe(false);
    await autoArchive();
    expect(await status(s.id)).toBe("archived");
  });

  it("catégorie sans équipe ayant pris part (refusée) : ne suspend pas", async () => {
    const s = await seed({ endsInDays: -31, teamStatus: "rejected" });
    expect((await one<{ v: boolean }>("select public.archive_suspended($1) v", [s.id])).v).toBe(false);
    await autoArchive();
    expect(await status(s.id)).toBe("archived");
  });

  it("tournoi non terminé : jamais archivé automatiquement", async () => {
    const s = await seed({ endsInDays: -60, status: "in_progress", nationalQualifier: false });
    await autoArchive();
    expect(await status(s.id)).toBe("in_progress");
  });

  it("aucun droit d'exécution pour les rôles de l'API ; tâche pg_cron nocturne", async () => {
    const fn = await one(
      `select has_function_privilege('anon', 'public.auto_archive_tournaments()', 'execute') anon_x,
         has_function_privilege('authenticated', 'public.auto_archive_tournaments()', 'execute') auth_x,
         has_function_privilege('service_role', 'public.auto_archive_tournaments()', 'execute') svc_x`,
    );
    expect(fn).toEqual({ anon_x: false, auth_x: false, svc_x: false });
    expect(await db.query("select extname from pg_extension where extname = 'pg_cron'")).toEqual([
      { extname: "pg_cron" },
    ]);
    expect(await db.query("select schedule, command from cron.job where jobname = 'auto-archive-tournaments'")).toEqual(
      [{ schedule: "0 2 * * *", command: "select public.auto_archive_tournaments()" }],
    );
  });
});

describe("archivage en lot et liste « Archivage suspendu »", () => {
  it("archive_tournaments : chargé FORBIDDEN ; architecte, nombre exact, ignore les non terminés", async () => {
    const a = await seed();
    const b = await seed({ committee: f.c57 });
    const running = await seed({ status: "in_progress" });
    const done = await seed({ status: "archived" });
    const ids = [a.id, b.id, running.id, done.id, a.id];
    await expectRaise(callAs(f.manager54, ARCHIVE_MANY, [ids]), "FORBIDDEN");
    expect(await status(a.id)).toBe("finished");
    const res = await callAs<{ n: number }>(f.architect, ARCHIVE_MANY, [ids]);
    expect(res).toEqual([{ n: 2 }]);
    expect([await status(a.id), await status(b.id), await status(running.id), await status(done.id)]).toEqual([
      "archived",
      "archived",
      "in_progress",
      "archived",
    ]);
    expect(await callAs<{ n: number }>(f.architect, ARCHIVE_MANY, [[]])).toEqual([{ n: 0 }]);
  });

  it("archive_suspended_list : architecte seulement, filtres comité et saison", async () => {
    const s54 = await seed({ endsInDays: -45 });
    const s57 = await seed({ committee: f.c57, endsInDays: -45 });
    const old57 = await seed({ committee: f.c57, season: f.otherSeasonId, endsInDays: -400 });
    const notDue = await seed({ endsInDays: -5 });
    const notSuspended = await seed({ endsInDays: -45 });
    await qualify(notSuspended);
    const nonQualifier = await seed({ endsInDays: -45, nationalQualifier: false });

    await expectRaise(callAs(f.manager54, SUSPENDED_LIST, [null, null]), "FORBIDDEN");

    type Item = { tournamentId: string; name: string; committee: string; endsOn: string; dueOn: string };
    const list = async (committee: string | null, season: string | null) =>
      (await callAs<{ v: Item[] }>(f.architect, SUSPENDED_LIST, [committee, season]))[0].v;

    const all = (await list(null, null)).map((i) => i.tournamentId);
    expect(all).toEqual(expect.arrayContaining([s54.id, s57.id, old57.id]));
    for (const excluded of [notDue.id, notSuspended.id, nonQualifier.id]) expect(all).not.toContain(excluded);

    const by57 = await list(f.c57, null);
    expect(by57.map((i) => i.tournamentId).sort()).toEqual(expect.arrayContaining([s57.id, old57.id].sort()));
    expect(by57.map((i) => i.tournamentId)).not.toContain(s54.id);

    const by57Current = await list(f.c57, f.seasonId);
    expect(by57Current.map((i) => i.tournamentId)).toContain(s57.id);
    expect(by57Current.map((i) => i.tournamentId)).not.toContain(old57.id);

    const bySeason = await list(null, f.otherSeasonId);
    expect(bySeason.map((i) => i.tournamentId)).toEqual([old57.id]);
    const item = bySeason[0];
    const expected = await one<{ ends_on: string; due_on: string; committee: string }>(
      `select to_char(t.ends_on, 'YYYY-MM-DD') ends_on, to_char(t.ends_on + 30, 'YYYY-MM-DD') due_on, c.name committee
       from tournaments t join committees c on c.id = t.committee_id where t.id = $1`,
      [old57.id],
    );
    expect(item).toEqual({
      tournamentId: old57.id,
      name: "Tournoi archivage",
      committee: expected.committee,
      endsOn: expected.ends_on,
      dueOn: expected.due_on,
    });
  });

  it("archive_due_on / archive_suspended : chargé du tournoi ou architecte seulement", async () => {
    const s = await seed();
    await expectRaise(callAs(f.manager57, "select public.archive_due_on($1)", [s.id]), "FORBIDDEN");
    await expectRaise(callAs(f.manager57, "select public.archive_suspended($1)", [s.id]), "FORBIDDEN");
    const [r] = await callAs<{ due: string; suspended: boolean }>(
      f.manager54,
      "select to_char(public.archive_due_on($1), 'YYYY-MM-DD') due, public.archive_suspended($1) suspended",
      [s.id],
    );
    expect(r.suspended).toBe(true);
    expect(r.due).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

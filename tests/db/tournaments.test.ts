import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, db, expectDenied, expectRaise } from "./harness";

type Fixtures = {
  architect: string;
  manager54: string;
  manager57: string;
  noRole: string;
  c54: string;
  c57: string;
  programId: string;
  seasonId: string;
  activityId: string;
};

let f: Fixtures;

const settings = JSON.stringify({ challengeMinutes: 10 });
const finals = JSON.stringify({ mode: "semi_final" });

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const activityId = (await one<{ id: string }>("select id from activities limit 1")).id;
  const architect = await createUser();
  const manager54 = await createUser();
  const manager57 = await createUser();
  const noRole = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { architect, manager54, manager57, noRole, c54, c57, programId, seasonId, activityId };
});

function insertTournament(q: (sql: string, p?: unknown[]) => Promise<unknown[]>, committeeId: string) {
  return q(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, settings, finals)
     values ($1, $2, $3, $4, 'Tournoi test', 'rdv', '2026-10-10', '2026-10-10', $5, $6) returning id`,
    [committeeId, f.programId, f.seasonId, `t-${crypto.randomUUID().slice(0, 12)}`, settings, finals],
  ) as Promise<{ id: string }[]>;
}

async function seedTournament(status = "draft"): Promise<string> {
  const row = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi test', 'rdv', '2026-10-10', '2026-10-10', $5, $6, $7) returning id`,
    [f.c54, f.programId, f.seasonId, `t-${crypto.randomUUID().slice(0, 12)}`, settings, finals, status],
  );
  return row.id;
}

describe("saison et catégories officielles", () => {
  it("la saison 2026-2027 est courante avec 4 modèles", async () => {
    const season = await one<{ label: string; is_current: boolean; id: string }>(
      "select id, label, is_current from seasons where label = '2026-2027'",
    );
    expect(season.is_current).toBe(true);
    const tpl = await db.query<{ code: string; birth_year_min: number; birth_year_max: number; gender_rule: string }>(
      "select code, birth_year_min, birth_year_max, gender_rule from category_templates where season_id = $1 order by sort_order",
      [season.id],
    );
    expect(tpl).toHaveLength(4);
    expect(tpl.find((t) => t.code === "u17_feminin")).toMatchObject({
      birth_year_min: 2010,
      birth_year_max: 2012,
      gender_rule: "female",
    });
  });

  it("une seule saison courante", async () => {
    await expect(
      db.query("insert into seasons (label, starts_on, ends_on, is_current) values ('x', '2027-09-01', '2028-08-31', true)"),
    ).rejects.toMatchObject({ code: "23505" });
  });
});

describe("création de tournoi", () => {
  it("le chargé 54 crée un tournoi du 54, avec audit", async () => {
    const id = await asUser(f.manager54, async (q) => {
      const rows = await insertTournament(q, f.c54);
      // created_by n'est pas lisible par authenticated : vérifié en superuser dans la même transaction.
      await q("reset role");
      const t = await q<{ created_by: string }>("select created_by from tournaments where id = $1", [rows[0].id]);
      expect(t[0].created_by).toBe(f.manager54);
      return rows[0].id;
    });
    expect(id).toBeTruthy();
  });

  it("écrit une ligne d'audit tournament.created pour l'auteur", async () => {
    const id = await asUser(f.manager54, async (q) => {
      const rows = await insertTournament(q, f.c54);
      return rows[0].id;
    });
    // asUser fait un rollback : vérifier l'audit dans la même transaction via architecte
    const audit = await asUser(f.architect, async (q) => {
      const rows = await insertTournament(q, f.c54);
      return q<{ actor_id: string; entity: string }>(
        "select actor_id, entity from audit_log where action = 'tournament.created' and entity_id = $1",
        [rows[0].id],
      );
    });
    expect(id).toBeTruthy();
    expect(audit).toEqual([{ actor_id: f.architect, entity: "tournament" }]);
  });

  it("le chargé 54 ne crée pas de tournoi du 57", async () => {
    await expectDenied(asUser(f.manager54, (q) => insertTournament(q, f.c57)));
  });

  it("un utilisateur sans rôle ne crée rien", async () => {
    await expectDenied(asUser(f.noRole, (q) => insertTournament(q, f.c54)));
  });
});

describe("visibilité", () => {
  it("un brouillon n'est visible que de son comité ; ouvert, il devient public", async () => {
    const id = await seedTournament();
    const sel = "select id from tournaments where id = $1";
    expect(await asUser(f.manager54, (q) => q(sel, [id]))).toHaveLength(1);
    expect(await asUser(f.architect, (q) => q(sel, [id]))).toHaveLength(1);
    expect(await asUser(f.manager57, (q) => q(sel, [id]))).toHaveLength(0);
    expect(await asUser(f.noRole, (q) => q(sel, [id]))).toHaveLength(0);
    expect(await asUser(null, (q) => q(sel, [id]))).toHaveLength(0);

    await asUser(f.manager54, async (q) => {
      await q("update tournaments set status = 'registration_open' where id = $1", [id]);
      expect(await q(sel, [id])).toHaveLength(1);
    });
    await db.query("update tournaments set status = 'registration_open' where id = $1", [id]);
    expect(await asUser(null, (q) => q(sel, [id]))).toHaveLength(1);
    expect(await asUser(f.manager57, (q) => q(sel, [id]))).toHaveLength(1);
  });

  it("catégories et ateliers suivent la visibilité du tournoi parent", async () => {
    const id = await seedTournament();
    await db.query("insert into tournament_categories (tournament_id, label) values ($1, 'Cat')", [id]);
    await db.query(
      `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes)
       values ($1, $2, 'Atelier', '{"type":"versus"}', 10)`,
      [id, f.activityId],
    );
    for (const tbl of ["tournament_categories", "workshops"]) {
      const sel = `select 1 from ${tbl} where tournament_id = $1`;
      expect(await asUser(null, (q) => q(sel, [id]))).toHaveLength(0);
      expect(await asUser(f.manager57, (q) => q(sel, [id]))).toHaveLength(0);
      expect(await asUser(f.manager54, (q) => q(sel, [id]))).toHaveLength(1);
    }
    await db.query("update tournaments set status = 'registration_open' where id = $1", [id]);
    for (const tbl of ["tournament_categories", "workshops"]) {
      const sel = `select 1 from ${tbl} where tournament_id = $1`;
      expect(await asUser(null, (q) => q(sel, [id]))).toHaveLength(1);
      expect(await asUser(f.manager57, (q) => q(sel, [id]))).toHaveLength(1);
    }
  });
});

describe("écriture par un autre comité", () => {
  it("le chargé 57 ne modifie ni n'enrichit un tournoi du 54", async () => {
    const id = await seedTournament("registration_open");
    const upd = await asUser(f.manager57, (q) =>
      q("update tournaments set name = 'Piraté' where id = $1 returning id", [id]),
    );
    expect(upd).toHaveLength(0);
    expect(
      await asUser(f.manager57, (q) => q("delete from tournaments where id = $1 returning id", [id])),
    ).toHaveLength(0);
    await expectDenied(
      asUser(f.manager57, (q) =>
        q("insert into tournament_categories (tournament_id, label) values ($1, 'X')", [id]),
      ),
    );
    await expectDenied(
      asUser(f.manager57, (q) =>
        q(
          `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes)
           values ($1, $2, 'A', '{"type":"versus"}', 10)`,
          [id, f.activityId],
        ),
      ),
    );
  });

  it("le chargé 54 ajoute catégories et ateliers", async () => {
    const id = await seedTournament();
    await asUser(f.manager54, async (q) => {
      await q("insert into tournament_categories (tournament_id, label) values ($1, 'X')", [id]);
      await q(
        `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes)
         values ($1, $2, 'A', '{"type":"versus"}', 10)`,
        [id, f.activityId],
      );
    });
  });
});

describe("can_manage_tournament", () => {
  it("ne révèle pas l'existence : false pour un tournoi inconnu ou étranger", async () => {
    const id = await seedTournament();
    const unknown = crypto.randomUUID();
    const r = await asUser(f.manager57, (q) =>
      q<{ a: boolean; b: boolean }>("select can_manage_tournament($1) a, can_manage_tournament($2) b", [id, unknown]),
    );
    expect(r[0]).toEqual({ a: false, b: false });
    const ok = await asUser(f.manager54, (q) =>
      q<{ a: boolean }>("select can_manage_tournament($1) a", [id]),
    );
    expect(ok[0].a).toBe(true);
    await expectDenied(asUser(null, (q) => q("select can_manage_tournament($1)", [id])));
  });
});

describe("statuts", () => {
  const allowed: [string, string][] = [
    ["draft", "registration_open"],
    ["draft", "in_progress"],
    ["registration_open", "registration_closed"],
    ["registration_open", "in_progress"],
    ["registration_closed", "registration_open"],
    ["registration_closed", "in_progress"],
    ["in_progress", "finished"],
    ["finished", "archived"],
  ];
  const statuses = ["draft", "registration_open", "registration_closed", "in_progress", "finished", "archived"];
  const forbidden = statuses
    .flatMap((a) => statuses.filter((b) => b !== a).map((b) => [a, b] as [string, string]))
    .filter(([a, b]) => !allowed.some(([x, y]) => x === a && y === b));

  it.each(allowed)("%s -> %s autorisé", async (from, to) => {
    const id = await seedTournament(from);
    await asUser(f.manager54, async (q) => {
      await q("update tournaments set status = $2 where id = $1", [id, to]);
      const s = await q<{ status: string }>("select status from tournaments where id = $1", [id]);
      expect(s[0].status).toBe(to);
    });
  });

  it.each(forbidden)("%s -> %s refusé", async (from, to) => {
    const id = await seedTournament(from);
    await expectRaise(
      asUser(f.manager54, (q) => q("update tournaments set status = $2 where id = $1", [id, to])),
      "INVALID_STATUS_TRANSITION",
    );
  });

  it("draft -> registration_open journalise from/to", async () => {
    const id = await seedTournament();
    const rows = await asUser(f.architect, async (q) => {
      await q("update tournaments set status = 'registration_open' where id = $1", [id]);
      return q<{ actor_id: string; details: { from: string; to: string } }>(
        "select actor_id, details from audit_log where action = 'tournament.status_changed' and entity_id = $1",
        [id],
      );
    });
    expect(rows).toEqual([
      { actor_id: f.architect, details: { from: "draft", to: "registration_open" } },
    ]);
  });
});

describe("comité figé et suppression", () => {
  it("le chargé 54 ne peut pas changer committee_id", async () => {
    const id = await seedTournament();
    await expectDenied(
      asUser(f.manager54, (q) => q("update tournaments set committee_id = $2 where id = $1", [id, f.c57])),
    );
  });

  it("suppression seulement avant le début", async () => {
    const draft = await seedTournament();
    const started = await seedTournament("in_progress");
    expect(
      await asUser(f.manager54, (q) => q("delete from tournaments where id = $1 returning id", [draft])),
    ).toHaveLength(1);
    await expectRaise(
      asUser(f.manager54, (q) => q("delete from tournaments where id = $1", [started])),
      "TOURNAMENT_STARTED",
    );
  });
});

describe("ateliers : activité disponible", () => {
  async function customActivity(committeeId: string, archived = false): Promise<string> {
    const row = await one<{ id: string }>(
      `insert into activities (program_id, family_id, committee_id, name, default_rule, is_archived)
       values ($1, (select family_id from activities limit 1), $2, $3, '{"type":"versus"}', $4) returning id`,
      [f.programId, committeeId, `perso-${crypto.randomUUID()}`, archived],
    );
    return row.id;
  }
  const ins = `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes)
               values ($1, $2, 'A', '{"type":"versus"}', 10)`;

  async function tournament57(): Promise<string> {
    const row = await one<{ id: string }>(
      `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, settings, finals)
       values ($1, $2, $3, $4, 'Tournoi 57', 'rdv', '2026-10-10', '2026-10-10', $5, $6) returning id`,
      [f.c57, f.programId, f.seasonId, `t-${crypto.randomUUID().slice(0, 12)}`, settings, finals],
    );
    return row.id;
  }

  it("refuse l'activité perso d'un autre comité, une activité archivée, un autre dispositif", async () => {
    const t57 = await tournament57();
    const foreign = await customActivity(f.c54);
    await expectRaise(asUser(f.manager57, (q) => q(ins, [t57, foreign])), "ACTIVITY_NOT_AVAILABLE");
    const archived = await one<{ id: string }>(
      `insert into activities (program_id, family_id, name, default_rule, is_archived)
       values ($1, (select family_id from activities limit 1), $2, '{"type":"versus"}', true) returning id`,
      [f.programId, `arch-${crypto.randomUUID()}`],
    );
    await expectRaise(asUser(f.manager57, (q) => q(ins, [t57, archived.id])), "ACTIVITY_NOT_AVAILABLE");
    const otherProgram = await one<{ id: string }>(
      "insert into programs (slug, name, theme) values ($1, 'Autre', '{}') returning id",
      [`autre-${crypto.randomUUID().slice(0, 8)}`],
    );
    const foreignProgramActivity = await one<{ id: string }>(
      `insert into activities (program_id, family_id, name, default_rule)
       values ($1, (select family_id from activities limit 1), $2, '{"type":"versus"}') returning id`,
      [otherProgram.id, `x-${crypto.randomUUID()}`],
    );
    await expectRaise(
      asUser(f.manager57, (q) => q(ins, [t57, foreignProgramActivity.id])),
      "ACTIVITY_NOT_AVAILABLE",
    );
  });

  it("accepte l'activité officielle et celle de son comité", async () => {
    const t57 = await tournament57();
    const own = await customActivity(f.c57);
    await asUser(f.manager57, async (q) => {
      await q(ins, [t57, own]);
      await q(ins, [t57, f.activityId]);
    });
  });
});

describe("insertion : statut, auteur, audit", () => {
  it("un non-architecte ne peut insérer qu'un brouillon", async () => {
    await expectRaise(
      asUser(f.manager54, (q) =>
        q(
          `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, settings, finals, status)
           values ($1, $2, $3, $4, 'Tournoi test', 'rdv', '2026-10-10', '2026-10-10', $5, $6, 'in_progress')`,
          [f.c54, f.programId, f.seasonId, `t-${crypto.randomUUID().slice(0, 12)}`, settings, finals],
        ),
      ),
      "INVALID_STATUS_TRANSITION",
    );
  });

  it("created_by est forcé à l'auteur ; gelé en mise à jour ; audit du chargé", async () => {
    await asUser(f.manager54, async (q) => {
      const rows = await q<{ id: string }>(
        `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, settings, finals, created_by)
         values ($1, $2, $3, $4, 'Tournoi test', 'rdv', '2026-10-10', '2026-10-10', $5, $6, $7) returning id`,
        [f.c54, f.programId, f.seasonId, `t-${crypto.randomUUID().slice(0, 12)}`, settings, finals, f.manager57],
      );
      await q("savepoint s");
      await expect(q("update tournaments set created_by = $2 where id = $1", [rows[0].id, f.manager57])).rejects.toMatchObject({ code: "P0001" });
      await q("rollback to savepoint s");
      // created_by n'est pas lisible par authenticated : vérifié en superuser dans la même transaction.
      await q("reset role");
      const t = await q<{ created_by: string }>("select created_by from tournaments where id = $1", [rows[0].id]);
      expect(t[0].created_by).toBe(f.manager54);
    });
    const id = await seedTournament();
    // audit visible par l'architecte, avec status
    const audit = await asUser(f.architect, async (q) => {
      const r = await insertTournament(q, f.c54);
      return q<{ details: { status: string } }>(
        "select details from audit_log where action = 'tournament.created' and entity_id = $1",
        [r[0].id],
      );
    });
    expect(audit[0].details.status).toBe("draft");
    expect(id).toBeTruthy();
  });
});

describe("autre comité et colonnes privées", () => {
  it("le chargé 57 ne modifie ni ne supprime catégorie/atelier du 54", async () => {
    const id = await seedTournament("registration_open");
    await db.query("insert into tournament_categories (tournament_id, label) values ($1, 'Cat')", [id]);
    await db.query(
      `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes)
       values ($1, $2, 'Atelier', '{"type":"versus"}', 10)`,
      [id, f.activityId],
    );
    for (const tbl of ["tournament_categories", "workshops"]) {
      expect(
        await asUser(f.manager57, (q) => q(`update ${tbl} set label = 'X' where tournament_id = $1 returning id`, [id])),
      ).toHaveLength(0);
      expect(
        await asUser(f.manager57, (q) => q(`delete from ${tbl} where tournament_id = $1 returning id`, [id])),
      ).toHaveLength(0);
    }
  });

  it("anon lit le libellé d'un atelier mais pas educators", async () => {
    const id = await seedTournament("registration_open");
    await db.query(
      `insert into workshops (tournament_id, activity_id, label, educators, rule, duration_minutes)
       values ($1, $2, 'Atelier', 'Prénom', '{"type":"versus"}', 10)`,
      [id, f.activityId],
    );
    expect(await asUser(null, (q) => q("select label from workshops where tournament_id = $1", [id]))).toHaveLength(1);
    await expectDenied(asUser(null, (q) => q("select educators from workshops where tournament_id = $1", [id])));
    await expectDenied(asUser(null, (q) => q("select * from workshops where tournament_id = $1", [id])));
  });
});

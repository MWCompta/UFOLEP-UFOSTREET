import { beforeAll, describe, expect, it } from "vitest";
import { asUser, beginAsUser, createUser, db, expectRaise } from "./harness";

type Fixtures = {
  manager54: string;
  manager57: string;
  c54: string;
  programId: string;
  seasonId: string;
};
let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function seed(status: string): Promise<string> {
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, location, starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi visuels', 'rdv', 'Gymnase de Lunéville', '2027-04-10', '2027-04-11', '{}', '{"mode":"final"}', $5) returning id`,
    [f.c54, f.programId, f.seasonId, `tv-${crypto.randomUUID().slice(0, 12)}`, status],
  );
  return t.id;
}

async function callAs<T>(userId: string | null, sql: string, params: unknown[]): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

async function expectCode(p: Promise<unknown>, code: string): Promise<void> {
  try {
    await p;
  } catch (err) {
    expect((err as { code?: string }).code).toBe(code);
    return;
  }
  throw new Error(`Erreur ${code} attendue, mais la requête a réussi`);
}

type Visuals = {
  structure_logo_path: string | null;
  structure_name: string | null;
  poster_image_path: string | null;
  poster_pdf_path: string | null;
};
const VISUALS = "select structure_logo_path, structure_name, poster_image_path, poster_pdf_path from tournaments where id = $1";
const SET_STRUCTURE = "select public.set_tournament_structure($1, $2, $3)";
const SET_POSTER = "select public.set_tournament_poster($1, $2, $3)";

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const manager54 = await createUser();
  const manager57 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { manager54, manager57, c54, programId, seasonId };
});

describe("logo de structure et affiche", () => {
  it("le chargé du comité règle puis efface structure et affiche ; anon lit les 4 colonnes", async () => {
    const id = await seed("registration_open");
    await callAs(f.manager54, SET_STRUCTURE, [id, `${id}/logo-1.png`, "MJC Lunéville"]);
    await callAs(f.manager54, SET_POSTER, [id, `${id}/affiche-1.webp`, `${id}/affiche-1.pdf`]);
    const expected: Visuals = {
      structure_logo_path: `${id}/logo-1.png`,
      structure_name: "MJC Lunéville",
      poster_image_path: `${id}/affiche-1.webp`,
      poster_pdf_path: `${id}/affiche-1.pdf`,
    };
    expect(await one<Visuals>(VISUALS, [id])).toEqual(expected);
    expect(await asUser(null, (q) => q<Visuals>(VISUALS, [id]))).toEqual([expected]);

    await callAs(f.manager54, SET_STRUCTURE, [id, null, null]);
    await callAs(f.manager54, SET_POSTER, [id, null, null]);
    expect(await one<Visuals>(VISUALS, [id])).toEqual({
      structure_logo_path: null,
      structure_name: null,
      poster_image_path: null,
      poster_pdf_path: null,
    });
    const audit = await db.query<{ action: string }>(
      "select action from audit_log where entity_id = $1 and action like 'tournament.%_updated' order by id",
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      "tournament.structure_updated",
      "tournament.poster_updated",
      "tournament.structure_updated",
      "tournament.poster_updated",
    ]);
  });

  it("affiche image seule acceptée ; PDF sans image refusé par la contrainte", async () => {
    const id = await seed("draft");
    await callAs(f.manager54, SET_POSTER, [id, `${id}/affiche-1.webp`, null]);
    expect((await one<Visuals>(VISUALS, [id])).poster_image_path).toBe(`${id}/affiche-1.webp`);
    await expectCode(callAs(f.manager54, SET_POSTER, [id, null, `${id}/affiche-1.pdf`]), "23514");
  });

  it("nom de structure : 120 caractères au plus", async () => {
    const id = await seed("draft");
    await callAs(f.manager54, SET_STRUCTURE, [id, null, "x".repeat(120)]);
    await expectCode(callAs(f.manager54, SET_STRUCTURE, [id, null, "x".repeat(121)]), "23514");
  });

  it("refuse un chargé d'un autre comité, un anonyme et un tournoi inconnu", async () => {
    const id = await seed("registration_open");
    await expectRaise(callAs(f.manager57, SET_STRUCTURE, [id, null, "Autre"]), "FORBIDDEN");
    await expectRaise(callAs(f.manager57, SET_POSTER, [id, null, null]), "FORBIDDEN");
    await expectCode(callAs(null, SET_STRUCTURE, [id, null, "Anonyme"]), "42501");
    const unknown = crypto.randomUUID();
    await expectRaise(callAs(f.manager54, SET_POSTER, [unknown, null, null]), "FORBIDDEN");
  });

  it("tournoi archivé : TOURNAMENT_ARCHIVED", async () => {
    const id = await seed("archived");
    await expectRaise(callAs(f.manager54, SET_STRUCTURE, [id, `${id}/logo-1.png`, "MJC"]), "TOURNAMENT_ARCHIVED");
    await expectRaise(callAs(f.manager54, SET_POSTER, [id, null, null]), "TOURNAMENT_ARCHIVED");
  });

  it("chemin hors du tournoi ou avec « .. » : INVALID_PATH", async () => {
    const id = await seed("registration_open");
    const other = crypto.randomUUID();
    await expectRaise(callAs(f.manager54, SET_STRUCTURE, [id, `${other}/logo.png`, null]), "INVALID_PATH");
    await expectRaise(callAs(f.manager54, SET_STRUCTURE, [id, "autre-id/logo.png", null]), "INVALID_PATH");
    await expectRaise(callAs(f.manager54, SET_STRUCTURE, [id, `${id}/../${other}/logo.png`, null]), "INVALID_PATH");
    await expectRaise(callAs(f.manager54, SET_POSTER, [id, `${other}/affiche.webp`, null]), "INVALID_PATH");
    await expectRaise(
      callAs(f.manager54, SET_POSTER, [id, `${id}/affiche.webp`, `${other}/affiche.pdf`]),
      "INVALID_PATH",
    );
    expect(await one<Visuals>(VISUALS, [id])).toEqual({
      structure_logo_path: null,
      structure_name: null,
      poster_image_path: null,
      poster_pdf_path: null,
    });
  });
});

describe("écriture directe des chemins (politique tournaments_update)", () => {
  it("le chargé ne peut pas écrire un chemin hors du dossier du tournoi : contrainte 23514", async () => {
    const id = await seed("registration_open");
    const other = crypto.randomUUID();
    for (const column of ["structure_logo_path", "poster_image_path", "poster_pdf_path"]) {
      for (const bad of ["../x.png", `${other}/x.png`, `${id}/../${other}/x.png`, `${id}/`, `${id}/${"x".repeat(300)}`]) {
        // Image présente pour le PDF : seule la contrainte de chemin peut refuser.
        const extra = column === "poster_pdf_path" ? `, poster_image_path = '${id}/affiche.webp'` : "";
        await expectCode(
          callAs(f.manager54, `update tournaments set ${column} = $2${extra} where id = $1 returning id`, [id, bad]),
          "23514",
        );
      }
    }
    expect(await one<Visuals>(VISUALS, [id])).toEqual({
      structure_logo_path: null,
      structure_name: null,
      poster_image_path: null,
      poster_pdf_path: null,
    });
  });

  it("chemin du tournoi accepté en écriture directe", async () => {
    const id = await seed("registration_open");
    const rows = await callAs(
      f.manager54,
      "update tournaments set structure_logo_path = $2, poster_image_path = $3, poster_pdf_path = $4 where id = $1 returning id",
      [id, `${id}/logo-1.png`, `${id}/affiche-1.webp`, `${id}/affiche-1.pdf`],
    );
    expect(rows).toHaveLength(1);
  });
});

describe("suppression avant le début", () => {
  it("autorisée en brouillon, inscriptions ouvertes ou closes (équipe comprise)", async () => {
    for (const status of ["draft", "registration_open", "registration_closed"]) {
      const id = await seed(status);
      const cat = await one<{ id: string }>(
        `insert into tournament_categories (tournament_id, label, birth_year_min, birth_year_max, gender_rule, sort_order)
         values ($1, '11-14 ans', 2013, 2016, 'mixed', 0) returning id`,
        [id],
      );
      await db.query(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, 1, 'Équipe', 'Sam', 'sam@example.org', 'confirmed', 'online')`,
        [id, cat.id],
      );
      // Joueur·se seul·e : sa catégorie est « on delete restrict », la cascade doit passer quand même.
      await db.query(
        `insert into free_agents (tournament_id, category_id, last_name, first_name, birth_date, street, postal_code, city,
           parental_consent, image_consent, contact_name, contact_email, idempotency_key)
         values ($1, $2, 'Seul', 'Ana', '2014-05-12', 'rue des Tests', '54300', 'Lunéville', true, true, 'Sam', 'sam@example.org', $3)`,
        [id, cat.id, crypto.randomUUID()],
      );
      expect(
        await callAs(f.manager54, "delete from tournaments where id = $1 returning id", [id]),
        status,
      ).toHaveLength(1);
      expect(await db.query("select 1 from tournaments where id = $1", [id])).toHaveLength(0);
    }
  });

  it("inscriptions closes avec planning publié (jours, pause, rencontres) : supprimé, planning emporté", async () => {
    const id = await seed("registration_closed");
    const cat = await one<{ id: string }>(
      `insert into tournament_categories (tournament_id, label, birth_year_min, birth_year_max, gender_rule, sort_order)
       values ($1, '11-14 ans', 2013, 2016, 'mixed', 0) returning id`,
      [id],
    );
    const teams: string[] = [];
    for (const n of [1, 2]) {
      teams.push(
        (
          await one<{ id: string }>(
            `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
             values ($1, $2, $3, $4, 'Sam', 'sam@example.org', 'confirmed', 'online') returning id`,
            [id, cat.id, n, `Équipe ${n}`],
          )
        ).id,
      );
    }
    const activity = (
      await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [
        f.programId,
      ])
    ).id;
    const workshop = (
      await one<{ id: string }>(
        `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes)
         values ($1, $2, 'Foot', 'Terrain 1', '{"type":"versus"}', 10) returning id`,
        [id, activity],
      )
    ).id;
    await db.query(
      `insert into schedules (tournament_id, scenario, round_minutes, status, published_snapshot, published_version, published_at)
       values ($1, 'single_day', 10, 'published', '{}', 1, now())`,
      [id],
    );
    await db.query(
      "insert into schedule_days (tournament_id, day_index, date, start_time, round_count) values ($1, 1, '2027-04-10', '09:00', 2)",
      [id],
    );
    await db.query(
      `insert into schedule_breaks (tournament_id, day_index, after_round, kind, label, minutes)
       values ($1, 1, 1, 'pause', 'Pause', 5)`,
      [id],
    );
    for (const round of [1, 2]) {
      const match = await one<{ id: string }>(
        `insert into matches (tournament_id, phase, round, workshop_id, category_id)
         values ($1, 'rotation', $2, $3, $4) returning id`,
        [id, round, workshop, cat.id],
      );
      await db.query("insert into match_teams (match_id, team_id, position) values ($1, $2, 1), ($1, $3, 2)", [
        match.id,
        teams[0],
        teams[1],
      ]);
    }

    expect(await callAs(f.manager54, "delete from tournaments where id = $1 returning id", [id])).toHaveLength(1);
    for (const table of ["tournaments", "schedules", "schedule_days", "schedule_breaks", "matches", "teams", "workshops"]) {
      const column = table === "tournaments" ? "id" : "tournament_id";
      expect(await db.query(`select 1 from ${table} where ${column} = $1`, [id]), table).toHaveLength(0);
    }
    expect(await db.query("select 1 from match_teams where team_id = any($1::uuid[])", [teams])).toHaveLength(0);
  });

  it("refusée une fois le tournoi commencé : TOURNAMENT_STARTED", async () => {
    for (const status of ["in_progress", "finished", "archived"]) {
      const id = await seed(status);
      await expectRaise(callAs(f.manager54, "delete from tournaments where id = $1", [id]), "TOURNAMENT_STARTED");
      expect(await db.query("select 1 from tournaments where id = $1", [id])).toHaveLength(1);
    }
  });
});

describe("bucket tournament-assets", () => {
  it("accepte le PDF jusqu'à 10 Mo (si le schéma storage existe)", async () => {
    const hasStorage = await db.query("select 1 from pg_namespace where nspname = 'storage'");
    if (hasStorage.length === 0) return;
    const bucket = await one<{ file_size_limit: number; allowed_mime_types: string[] }>(
      "select file_size_limit, allowed_mime_types from storage.buckets where id = 'tournament-assets'",
    );
    expect(Number(bucket.file_size_limit)).toBe(10485760);
    expect(bucket.allowed_mime_types).toEqual(["image/png", "image/jpeg", "image/webp", "application/pdf"]);
  });
});

describe("duplication", () => {
  it("recopie structure_name, pas les chemins de fichiers", async () => {
    const id = await seed("finished");
    await db.query(
      `update tournaments set structure_name = 'MJC Lunéville', structure_logo_path = $1 || '/logo-1.png',
         poster_image_path = $1 || '/affiche-1.webp' where id = $1::uuid`,
      [id],
    );
    const copy = await callAs<{ id: string }>(f.manager54, "select public.duplicate_tournament($1, $2, $3, $4, $5) id", [
      id,
      "Copie visuels",
      "2027-05-10",
      "2027-05-11",
      `copie-${crypto.randomUUID().slice(0, 12)}`,
    ]);
    expect(await one<Visuals>(VISUALS, [copy[0].id])).toEqual({
      structure_logo_path: null,
      structure_name: "MJC Lunéville",
      poster_image_path: null,
      poster_pdf_path: null,
    });
  });
});

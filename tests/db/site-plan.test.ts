import { beforeAll, describe, expect, it } from "vitest";
import { beginAsUser, createUser, db, expectRaise } from "./harness";

type Fixtures = {
  manager54: string;
  manager57: string;
  c54: string;
  c57: string;
  programId: string;
  seasonId: string;
  activity: string;
};
let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function seed(status: string): Promise<{ id: string; slug: string; ws: string[] }> {
  const slug = `sp-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type, location, starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi plan', 'rdv', 'Gymnase de Lunéville', '2027-04-10', '2027-04-11', '{}', '{"mode":"final"}', $5) returning id`,
    [f.c54, f.programId, f.seasonId, slug, status],
  );
  const ws: string[] = [];
  for (const label of ["Foot à 5", "Relais"]) {
    ws.push(
      (
        await one<{ id: string }>(
          `insert into workshops (tournament_id, activity_id, label, location_label, educators, rule, duration_minutes)
           values ($1, $2, $3, 'Terrain 1', 'Camille Martin', '{"type":"versus"}', 10) returning id`,
          [t.id, f.activity, label],
        )
      ).id,
    );
  }
  return { id: t.id, slug, ws };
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

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const activity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [
      programId,
    ])
  ).id;
  const manager54 = await createUser();
  const manager57 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { manager54, manager57, c54, c57, programId, seasonId, activity };
});

const SET_POS = "select public.set_workshop_plan_position($1, $2, $3)";
const SET_PLAN = "select public.set_site_plan($1, $2)";

describe("plan du site : positions", () => {
  it("le chargé place puis retire un atelier", async () => {
    const t = await seed("registration_open");
    await callAs(f.manager54, SET_POS, [t.ws[0], 0.25, 0.75]);
    expect(await one("select plan_x::float8 x, plan_y::float8 y from workshops where id = $1", [t.ws[0]])).toEqual({
      x: 0.25,
      y: 0.75,
    });
    await callAs(f.manager54, SET_POS, [t.ws[0], null, null]);
    expect(await one("select plan_x x, plan_y y from workshops where id = $1", [t.ws[0]])).toEqual({
      x: null,
      y: null,
    });
  });

  it("refuse une position hors 0..1 ou à moitié renseignée", async () => {
    const t = await seed("registration_open");
    await expectRaise(callAs(f.manager54, SET_POS, [t.ws[0], 1.2, 0.5]), "PLAN_POSITION_INVALID");
    await expectRaise(callAs(f.manager54, SET_POS, [t.ws[0], 0.5, null]), "PLAN_POSITION_INVALID");
  });

  it("refuse un chargé d'un autre comité, un anonyme et un atelier inconnu", async () => {
    const t = await seed("registration_open");
    await expectRaise(callAs(f.manager57, SET_POS, [t.ws[0], 0.5, 0.5]), "FORBIDDEN");
    await expectRaise(callAs(f.manager54, SET_POS, [crypto.randomUUID(), 0.5, 0.5]), "FORBIDDEN");
  });
});

describe("plan du site : image", () => {
  it("enregistre puis retire le chemin ; refuse le chemin d'un autre tournoi", async () => {
    const t = await seed("registration_open");
    const other = await seed("registration_open");
    await expectRaise(callAs(f.manager54, SET_PLAN, [t.id, `${other.id}/plan-1.png`]), "SITE_PLAN_PATH_INVALID");
    await expectRaise(callAs(f.manager54, SET_PLAN, [t.id, "plan-1.png"]), "SITE_PLAN_PATH_INVALID");
    await callAs(f.manager54, SET_PLAN, [t.id, `${t.id}/plan-1.png`]);
    expect((await one<{ p: string }>("select site_plan_path p from tournaments where id = $1", [t.id])).p).toBe(
      `${t.id}/plan-1.png`,
    );
    await callAs(f.manager54, SET_PLAN, [t.id, null]);
    expect(
      (await one<{ p: string | null }>("select site_plan_path p from tournaments where id = $1", [t.id])).p,
    ).toBeNull();
    await expectRaise(callAs(f.manager57, SET_PLAN, [t.id, null]), "FORBIDDEN");
  });

  it("refuse un chemin avec « .. » ou réduit au dossier du tournoi", async () => {
    const t = await seed("registration_open");
    const other = crypto.randomUUID();
    for (const bad of [`${t.id}/../${other}/plan.png`, `${t.id}/`]) {
      await expectRaise(callAs(f.manager54, SET_PLAN, [t.id, bad]), "SITE_PLAN_PATH_INVALID");
    }
  });

  it("écriture directe (politique tournaments_update) : chemin hors du dossier refusé par la contrainte 23514", async () => {
    const t = await seed("registration_open");
    const other = crypto.randomUUID();
    const update = "update tournaments set site_plan_path = $2 where id = $1 returning id";
    for (const bad of ["../x.png", `${other}/plan.png`, `${t.id}/../${other}/plan.png`, `${t.id}/`, `${t.id}/${"x".repeat(300)}`]) {
      await expectCode(callAs(f.manager54, update, [t.id, bad]), "23514");
    }
    expect(
      (await one<{ p: string | null }>("select site_plan_path p from tournaments where id = $1", [t.id])).p,
    ).toBeNull();
    expect(await callAs(f.manager54, update, [t.id, `${t.id}/plan-3.png`])).toHaveLength(1);
  });

  it("audit sans donnée personnelle", async () => {
    const t = await seed("registration_open");
    await callAs(f.manager54, SET_PLAN, [t.id, `${t.id}/plan-2.webp`]);
    const a = await one<{ details: Record<string, unknown> }>(
      "select details from audit_log where action = 'site_plan.updated' and entity_id = $1 order by created_at desc limit 1",
      [t.id],
    );
    expect(Object.keys(a.details).sort()).toEqual(["tournament_id"]);
  });

  it("storage_tournament_id : null si le chemin est mal formé", async () => {
    const id = crypto.randomUUID();
    const r = await one<{ a: string | null; b: string | null; c: string | null }>(
      "select public.storage_tournament_id($1) a, public.storage_tournament_id('pas-un-uuid/x.png') b, public.storage_tournament_id('') c",
      [`${id}/plan-1.png`],
    );
    expect(r).toEqual({ a: id, b: null, c: null });
  });
});

describe("plan du site : lecture publique", () => {
  it("null pour un brouillon", async () => {
    const t = await seed("draft");
    expect((await callAs<{ r: unknown }>(null, "select public.public_site_plan($1) r", [t.slug]))[0].r).toBeNull();
  });

  it("n'expose que workshopId, label, x, y des ateliers placés", async () => {
    const t = await seed("registration_open");
    await callAs(f.manager54, SET_POS, [t.ws[0], 0.1, 0.9]);
    await callAs(f.manager54, SET_PLAN, [t.id, `${t.id}/plan-3.jpeg`]);
    const r = (
      await callAs<{ r: { imagePath: string | null; markers: Record<string, unknown>[] } }>(
        null,
        "select public.public_site_plan($1) r",
        [t.slug],
      )
    )[0].r;
    expect(Object.keys(r).sort()).toEqual(["endsOn", "imagePath", "location", "markers", "name", "startsOn"]);
    expect(r.imagePath).toBe(`${t.id}/plan-3.jpeg`);
    expect(r.markers).toHaveLength(1);
    expect(Object.keys(r.markers[0]).sort()).toEqual(["label", "locationLabel", "number", "workshopId", "x", "y"]);
    expect(r.markers[0]).toMatchObject({ workshopId: t.ws[0], label: "Foot à 5", x: 0.1, y: 0.9 });
  });

  it("numéro = rang parmi tous les ateliers (sort_order, id), nom, lieu et dates du tournoi fournis", async () => {
    const t = await seed("registration_open");
    await callAs(f.manager54, SET_POS, [t.ws[1], 0.3, 0.4]);
    const order = (
      await callAs<{ id: string }>(null, "select id from workshops where tournament_id = $1 order by sort_order, id", [
        t.id,
      ])
    ).map((r) => r.id);
    const r = (
      await callAs<{
        r: {
          name: string;
          location: string;
          startsOn: string;
          endsOn: string;
          markers: { number: number; locationLabel: string }[];
        };
      }>(null, "select public.public_site_plan($1) r", [t.slug])
    )[0].r;
    expect(r.name).toBe("Tournoi plan");
    expect({ location: r.location, startsOn: r.startsOn, endsOn: r.endsOn }).toEqual({
      location: "Gymnase de Lunéville",
      startsOn: "2027-04-10",
      endsOn: "2027-04-11",
    });
    expect(r.markers).toHaveLength(1);
    expect(r.markers[0].number).toBe(order.indexOf(t.ws[1]) + 1);
    expect(r.markers[0].locationLabel).toBe("Terrain 1");
  });

  it("tournoi inconnu : null", async () => {
    expect(
      (await callAs<{ r: unknown }>(null, "select public.public_site_plan($1) r", ["inconnu-xyz"]))[0].r,
    ).toBeNull();
  });
});

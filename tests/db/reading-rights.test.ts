import { beforeAll, describe, expect, it } from "vitest";
import { asUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Prénoms des éducateur·rices et auteur d'un tournoi : servis aux personnes du tournoi
// (chargé·e, staff rattaché) par workshop_educators, jamais lus en direct par une session
// connectée quelconque.

type Fixtures = { manager54: string; manager57: string; architect: string; c54: string; programId: string; seasonId: string; activityId: string };
let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function seedTournament(status = "registration_open"): Promise<{ id: string; workshopId: string }> {
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status, created_by)
     values ($1, $2, $3, $4, 'Tournoi droits', 'rdv', '2027-04-10', '2027-04-10', '{}', '{"mode":"final"}', $5, $6)
     returning id`,
    [f.c54, f.programId, f.seasonId, `rr-${crypto.randomUUID().slice(0, 12)}`, status, f.manager54],
  );
  const w = await one<{ id: string }>(
    `insert into workshops (tournament_id, activity_id, label, educators, rule, duration_minutes, sort_order)
     values ($1, $2, 'Foot à 5', 'Samia, Hugo', '{"type":"versus"}', 10, 1) returning id`,
    [t.id, f.activityId],
  );
  return { id: t.id, workshopId: w.id };
}

/** Session anonyme rattachée au tournoi (accès staff actif). */
async function staffOf(tournamentId: string, role: string, opts: { revoked?: boolean; expired?: boolean } = {}): Promise<string> {
  const u = await createUser({ anonymous: true });
  const token = await one<{ id: string }>(
    `insert into staff_tokens (tournament_id, token_hash, label, staff_role, expires_at, revoked_at)
     values ($1, $2, 'Accueil', $3, $4, $5) returning id`,
    [
      tournamentId,
      `h-${crypto.randomUUID()}`,
      role,
      opts.expired ? new Date(Date.now() - 3600_000).toISOString() : new Date(Date.now() + 86_400_000).toISOString(),
      opts.revoked ? new Date().toISOString() : null,
    ],
  );
  await db.query("insert into staff_grants (token_id, user_id, display_name) values ($1, $2, 'Samir')", [token.id, u]);
  return u;
}

const EDUCATORS = "select workshop_id, educators from public.workshop_educators($1)";

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const activityId = (await one<{ id: string }>("select id from activities where program_id = $1 and committee_id is null and not is_archived limit 1", [programId])).id;
  const manager54 = await createUser();
  const manager57 = await createUser();
  const architect = await createUser();
  await db.query("insert into role_assignments (user_id, role) values ($1, 'architect')", [architect]);
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { manager54, manager57, architect, c54, programId, seasonId, activityId };
});

describe("lecture directe refusée aux sessions connectées", () => {
  it("une session anonyme sans rattachement ne lit ni educators ni created_by d'un tournoi publié", async () => {
    const t = await seedTournament();
    const u = await createUser({ anonymous: true });
    await expectDenied(asUser(u, (q) => q("select educators from workshops where tournament_id = $1", [t.id])));
    await expectDenied(asUser(u, (q) => q("select * from workshops where tournament_id = $1", [t.id])));
    await expectDenied(asUser(u, (q) => q("select created_by from tournaments where id = $1", [t.id])));
    await expectDenied(asUser(u, (q) => q("select * from tournaments where id = $1", [t.id])));
  });

  it("les autres colonnes restent lisibles", async () => {
    const t = await seedTournament();
    const u = await createUser({ anonymous: true });
    const w = await asUser(u, (q) =>
      q<{ label: string }>(
        `select id, tournament_id, activity_id, label, location_label, rule, duration_minutes, sort_order,
           in_rotation, plan_x, plan_y, closed_at from workshops where tournament_id = $1`,
        [t.id],
      ),
    );
    expect(w.map((r) => r.label)).toEqual(["Foot à 5"]);
    const rows = await asUser(u, (q) =>
      q<{ name: string }>(
        `select id, committee_id, program_id, season_id, slug, name, event_type, starts_on, ends_on, location,
           description, status, settings, finals, created_at, site_plan_path, structure_logo_path, structure_name,
           poster_image_path, poster_pdf_path from tournaments where id = $1`,
        [t.id],
      ),
    );
    expect(rows.map((r) => r.name)).toEqual(["Tournoi droits"]);
  });

  it("le·la chargé·e ne lit plus created_by en direct non plus (lecture par les fonctions du serveur)", async () => {
    const t = await seedTournament();
    await expectDenied(asUser(f.manager54, (q) => q("select created_by from tournaments where id = $1", [t.id])));
    await expectDenied(asUser(f.manager54, (q) => q("select educators from workshops where tournament_id = $1", [t.id])));
  });

  it("le·la chargé·e modifie toujours les prénoms (écriture inchangée)", async () => {
    const t = await seedTournament();
    const rows = await asUser(f.manager54, (q) =>
      q("update workshops set educators = 'Léa' where id = $1 returning id", [t.workshopId]),
    );
    expect(rows).toHaveLength(1);
  });
});

describe("workshop_educators", () => {
  it("le·la chargé·e du tournoi et l'architecte obtiennent les prénoms", async () => {
    const t = await seedTournament();
    for (const user of [f.manager54, f.architect]) {
      const rows = await asUser(user, (q) => q<{ workshop_id: string; educators: string }>(EDUCATORS, [t.id]));
      expect(rows).toEqual([{ workshop_id: t.workshopId, educators: "Samia, Hugo" }]);
    }
  });

  it("le·la chargé·e voit aussi les prénoms d'un tournoi en brouillon", async () => {
    const t = await seedTournament("draft");
    const rows = await asUser(f.manager54, (q) => q<{ educators: string }>(EDUCATORS, [t.id]));
    expect(rows.map((r) => r.educators)).toEqual(["Samia, Hugo"]);
  });

  it("un staff rattaché au tournoi obtient les prénoms, quel que soit son rôle", async () => {
    const t = await seedTournament();
    for (const role of ["reception", "scorer", "scorekeeper", "full"]) {
      const staff = await staffOf(t.id, role);
      const rows = await asUser(staff, (q) => q<{ workshop_id: string; educators: string }>(EDUCATORS, [t.id]));
      expect(rows, role).toEqual([{ workshop_id: t.workshopId, educators: "Samia, Hugo" }]);
    }
  });

  it("FORBIDDEN : session anonyme non rattachée, staff d'un autre tournoi, accès révoqué ou expiré, autre comité, anon", async () => {
    const t = await seedTournament();
    const other = await seedTournament();
    const callers = [
      await createUser({ anonymous: true }),
      await staffOf(other.id, "full"),
      await staffOf(t.id, "full", { revoked: true }),
      await staffOf(t.id, "full", { expired: true }),
      f.manager57,
      await createUser(),
    ];
    for (const u of callers) await expectRaise(asUser(u, (q) => q(EDUCATORS, [t.id])), "FORBIDDEN");
    await expect(asUser(null, (q) => q(EDUCATORS, [t.id]))).rejects.toMatchObject({ code: "42501" });
  });

  it("droits d'exécution : authenticated seulement", async () => {
    const [r] = await db.query<{ anon: boolean; auth: boolean; definer: boolean; config: string[] }>(`
      select has_function_privilege('anon', 'public.workshop_educators(uuid)', 'execute') anon,
        has_function_privilege('authenticated', 'public.workshop_educators(uuid)', 'execute') auth,
        p.prosecdef definer, p.proconfig config
      from pg_proc p where p.oid = 'public.workshop_educators(uuid)'::regprocedure`);
    expect(r).toEqual({ anon: false, auth: true, definer: true, config: ["search_path=\"\""] });
  });
});
